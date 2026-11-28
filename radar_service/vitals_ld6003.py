"""HLK-LD6003 60 GHz vital-signs radar reader for RadarSense (Group 2).

Protocol: "体征监测雷达模组通信协议 V1.02".
Frame:  55 AA | cmd(1) | len(1) | data(len) | checksum(2, big-endian, byte sum of everything before it)
UART:   115200 8N1.

The worker runs in its own thread inside service.py. It never touches the TI radar code.
It keeps the newest reading in VITALS (served as state["vitals"] by /api/state) and appends
every reading to logs/vitals_YYYYMMDD.csv so it can be compared with the oximeter later.

Run on its own (no web server) to test the radar:
    python vitals_ld6003.py --port COM8
"""
import csv
import datetime
import logging
import struct
import threading
import time
from pathlib import Path

VITALS_LOCK = threading.Lock()
VITALS = {'status': 'off', 'model': 'HLK-LD6003', 'port': None, 'error': None, 'updated_at': None}

PRESENCE = {0: 'none', 1: 'present', 2: 'weak'}
ACTIVITY = {0: 'none', 1: 'resting', 2: 'quiet', 3: 'moving', 4: 'continuous_moving'}
ALARM = {0: 'ok', 5: 'no_vital_signal', 12: 'rr_high', 13: 'rr_low'}
SLEEP = {1: 'awake', 2: 'rem', 3: 'light', 4: 'deep', 7: 'out_of_bed'}

CSV_FIELDS = ['iso_time', 'unix_time', 'heart_rate_bpm', 'breath_rate_bpm', 'presence', 'activity',
              'distance_cm', 'alarm', 'signal_db', 'in_bed_min', 'out_of_bed_min', 'sleep_state']


def checksum(b):
    return sum(b) & 0xFFFF


def build(cmd, data=b''):
    p = b'\x55\xAA' + bytes([cmd, len(data)]) + data
    return p + checksum(p).to_bytes(2, 'big')


def time_reply(online=True):
    n = datetime.datetime.now()
    return build(0x03, bytes([1, n.year - 2000, n.month, n.day, n.hour, n.minute, n.second,
                              n.isoweekday(), 0x5A if online else 0x00]))


class FrameParser:
    """Feed raw bytes, get complete (cmd, data) tuples. Handles split and merged packets."""

    def __init__(self):
        self.buf = bytearray()
        self.bad = 0

    def feed(self, chunk):
        self.buf += chunk
        out = []
        while True:
            i = self.buf.find(b'\x55\xAA')
            if i < 0:
                del self.buf[:-1]
                break
            del self.buf[:i]
            if len(self.buf) < 4:
                break
            total = self.buf[3] + 6
            if len(self.buf) < total:
                break
            frame = bytes(self.buf[:total])
            if checksum(frame[:-2]) != int.from_bytes(frame[-2:], 'big'):
                self.bad += 1
                del self.buf[:2]          # skip this sync word, look for the next one
                continue
            del self.buf[:total]
            out.append((frame[2], frame[4:-2]))
        return out


def decode_realtime(d):
    """Decode a 0x30 real-time frame (32 data bytes). Returns None if too short."""
    if len(d) < 21:
        return None
    sig = struct.unpack('>f', d[13:17])[0]
    r = {
        'heart_rate_bpm': d[6],
        'breath_rate_bpm': d[7],
        'presence': PRESENCE.get(d[8], d[8]),
        'activity': ACTIVITY.get(d[9], d[9]),
        'distance_cm': int.from_bytes(d[10:12], 'big'),
        'alarm': ALARM.get(d[12], d[12]),
        'signal_db': round(sig, 1) if sig == sig else None,   # NaN guard
        'in_bed_min': int.from_bytes(d[17:19], 'big'),
        'out_of_bed_min': int.from_bytes(d[19:21], 'big'),
        'sleep_state': SLEEP.get(d[22]) if len(d) > 22 else None,
    }
    # The module reports 0 when it has no value; send None so the UI shows "—" instead of 0 bpm.
    for k in ('heart_rate_bpm', 'breath_rate_bpm'):
        if r[k] == 0:
            r[k] = None
    return r


def _csv_writer(log_dir):
    log_dir.mkdir(exist_ok=True)
    path = log_dir / f'vitals_{datetime.date.today():%Y%m%d}.csv'
    new = not path.exists()
    fh = open(path, 'a', newline='', encoding='utf-8')
    w = csv.DictWriter(fh, fieldnames=CSV_FIELDS)
    if new:
        w.writeheader()
    return fh, w, path


def _configure(ser):
    """Make the module talk: report even with nobody there, 1 report/s, then ask for its info."""
    for pkt in (build(0x01), build(0xFA, b'\x00'), time_reply(True)):
        ser.write(pkt)
        time.sleep(0.15)


def vitals_worker(cfg, stop, log_dir):
    """Thread body. cfg = config.json "vitals" block. Reconnects every 5 s on any error."""
    import serial
    port, baud = cfg['port'], int(cfg.get('baud', 115200))
    stale_after = float(cfg.get('stale_seconds', 5))
    while not stop.is_set():
        try:
            with VITALS_LOCK:
                VITALS.update(status='connecting', port=port, error=None)
            with serial.Serial(port, baud, timeout=0.3, write_timeout=2) as ser:
                ser.reset_input_buffer()
                _configure(ser)
                parser, last_ping, last_frame = FrameParser(), time.time(), time.time()
                fh, writer, csv_path = _csv_writer(log_dir)
                logging.info('LD6003 vitals radar on %s, logging to %s', port, csv_path)
                with VITALS_LOCK:
                    VITALS.update(status='waiting', csv=csv_path.name)
                try:
                    while not stop.is_set():
                        now = time.time()
                        if now - last_ping > 5:                  # heartbeat keeps the link alive
                            ser.write(build(0x00))
                            last_ping = now
                        if now - last_frame > stale_after:
                            with VITALS_LOCK:
                                if VITALS['status'] == 'streaming':
                                    VITALS['status'] = 'stale'
                        for cmd, d in parser.feed(ser.read(256)):
                            last_frame = now
                            if cmd == 0x03:                      # module asks for the time
                                ser.write(time_reply(True))
                            elif cmd == 0x01 and len(d) >= 26:
                                with VITALS_LOCK:
                                    VITALS.update(firmware='v%.2f' % (int.from_bytes(d[7:9], 'big') / 100),
                                                  range_cm=[int.from_bytes(d[15:17], 'big'), int.from_bytes(d[13:15], 'big')],
                                                  device_id=d[0:6].hex())
                                if d[23] != 0 or d[25] != 1:     # make sure settings stuck
                                    _configure(ser)
                            elif cmd == 0x30:
                                r = decode_realtime(d)
                                if r is None:
                                    continue
                                with VITALS_LOCK:
                                    VITALS.update(r, status='streaming', updated_at=now, error=None,
                                                  checksum_errors=parser.bad)
                                writer.writerow(dict(r, iso_time=datetime.datetime.now().isoformat(timespec='milliseconds'),
                                                     unix_time=round(now, 3)))
                                fh.flush()
                finally:
                    fh.close()
        except Exception as exc:
            logging.warning('LD6003 vitals radar on %s failed: %s (retrying in 5 s)', port, exc)
            with VITALS_LOCK:
                VITALS.update(status='disconnected', error=str(exc))
            stop.wait(5)


def snapshot(stale_seconds=5):
    """Copy of VITALS for /api/state, with age and stale handling."""
    with VITALS_LOCK:
        v = dict(VITALS)
    if v.get('updated_at'):
        v['age_seconds'] = round(time.time() - v['updated_at'], 1)
        if v['age_seconds'] > stale_seconds and v['status'] == 'streaming':
            v['status'] = 'stale'
    if v['status'] != 'streaming':                      # never show old numbers as live
        for k in ('heart_rate_bpm', 'breath_rate_bpm'):
            v[k] = None
    return v


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser(description='Test the LD6003 on its own and print readings.')
    ap.add_argument('--port', default='COM8')
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO)
    stop = threading.Event()
    threading.Thread(target=vitals_worker, args=({'port': args.port}, stop, Path(__file__).parent / 'logs'),
                     daemon=True).start()
    try:
        while True:
            time.sleep(1)
            v = snapshot()
            print(f"[{v['status']:>12}] HR={v.get('heart_rate_bpm')} RR={v.get('breath_rate_bpm')} "
                  f"{v.get('presence')}/{v.get('activity')} {v.get('distance_cm')}cm "
                  f"sig={v.get('signal_db')}dB alarm={v.get('alarm')} {v.get('error') or ''}")
    except KeyboardInterrupt:
        stop.set()
