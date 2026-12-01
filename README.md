# MakingForGood mmWave Radar: fall-warning demo

A privacy-preserving fall warning for elderly care. A **TI IWR6843AOP** mmWave radar (3D People
Tracking firmware) tracks people in a room. A small Python service on a Windows laptop reads the
radar, decides whether someone has fallen, and shows everything on a local web page:
<http://127.0.0.1:8765/>. No camera and no cloud. Everything runs on the laptop.

This README is the **complete guide for setting the system up on a new laptop and testing it
without help**.

---

## 1. What is in this repository

| Path | What it is |
|---|---|
| `radar_service/service.py` | The service: reads the radar, fall rule, posture labels, web server, alert database |
| `radar_service/bootstrap.py` | Start-up checks, then starts `service.py` |
| `radar_service/Start-Radar.cmd` | **Double-click this to start everything** |
| `radar_service/config.json` | All settings: COM ports, detection area, fall rule numbers |
| `radar_service/cfg/AOP_6m_default.cfg` | Radar configuration sent to the radar at power-up (mounting height and tilt are in here) |
| `radar_service/ti_parser.py` | Reads the radar's data frames (the TI Toolbox is **not** needed) |
| `radar_service/web/` | The web page. `live-extras.js` adds the posture pop-ups, alarm sound and test-recording panel |
| `radar_service/replay_recording.py` | Re-runs a saved test recording through the fall rule, with no radar needed |
| `radar_service/test_recordings/` | Real recordings from 26 Nov 2026 (falls, sitting) for replay testing |
| `radar_service/tests/` | Automatic tests |
| `radar_service/README-ZH.md` | Older Chinese notes (some parts out of date; this README wins) |
| `docs/` | Project summary and the RadarSense user guide |
| `radar2_andar_adt6101p/` | Second radar (heartbeat), separate, work in progress, not needed for the demo |

---

## 2. What you need

- The radar board (TI IWR6843AOP) and a **USB data cable** (not a charge-only cable).
- A Windows 10/11 laptop.
- **Python 3.9 or newer.** Check in PowerShell with `python --version`. If it is missing, install it from
  <https://www.python.org/downloads/> and tick **"Add python.exe to PATH"** during installation.
- **Git**, from <https://git-scm.com/download/win>, or download the repository as a ZIP from GitHub.
- Optional: **Node.js**, only for the web-page tests.
- A **mat** for fall tests, a chair, and tape to mark the floor.

---

## 3. One-time laptop setup

### 3.1 Get the code

```powershell
git clone https://github.com/MuhammadAnasTahir/MakingForGoodmmRadar.git
cd MakingForGoodmmRadar\radar_service
```

If you already have it, update it with `git pull` instead.

### 3.2 Install the one Python package

```powershell
python -m pip install -r requirements.txt
```

This installs only `pyserial`.

### 3.3 USB driver

The radar's USB chip is a **Silicon Labs CP2105** (one USB plug, two serial ports).
1. Plug the radar in and open **Device Manager → Ports (COM & LPT)**.
2. If you see **two** entries named *"Silicon Labs Dual CP2105 USB to UART Bridge"*, the driver is fine.
3. If you see unknown devices instead, install the **CP210x Universal Windows Driver** from
   <https://www.silabs.com/developers/usb-to-uart-bridge-vcp-drivers>. Unzip it, right-click
   `silabser.inf` and choose **Install**. Then unplug the radar and plug it back in.

### 3.4 Set the COM port numbers

COM numbers are different on every laptop. In Device Manager, or with
`python -m serial.tools.list_ports -v`, find:

- **"Enhanced COM Port (COMx)"**: this is the **CLI** port.
- **"Standard COM Port (COMy)"**: this is the **DATA** port.

Open `radar_service/config.json` and set:

```json
"cli_port": "COMx",
"data_port": "COMy",
```

On Anas's laptop these are `COM5` (CLI) and `COM4` (DATA). If you swap them, the radar never starts.

---

## 4. Mounting the radar

The numbers in the software assume this exact mounting:

- **Height: 1.99 m** above the floor.
- Board **horizontal**, with the printed text the right way up, facing the open floor area.
- Tilted about **15° down**.
- The **S3 switch is OFF** (run mode), otherwise the radar never starts.

If you mount it differently, change **both** of these to the same three numbers
`height  0  tilt-degrees-down`:
- the `sensorPosition` line in `radar_service/cfg/AOP_6m_default.cfg`;
- `expected_sensor_position` in `config.json`.

Then replug the radar, because a changed cfg is only accepted at power-up.
`bootstrap.py` prints a warning if the two disagree.

**Floor layout for testing:**

```
                 (radar on the wall / tripod, 1.99 m high)
                               ▼
   ─────────────────────────[RADAR]─────────────────────────
                                |            x = 0, y = 0
                         1 m    |
                                |
                         2 m    |   [CHAIR]      ← y ≈ 2 m
                         2.5 m  |   [ MAT  ]     ← y ≈ 2–2.5 m, centred (x ≈ 0)
                         3 m    |
                         4.5 m ─┴─ end of detection area
          detection area: 2 m to the left and 2 m to the right of the radar
```

Put the **mat at 2–2.5 m straight in front of the radar, in the middle**, and tape that spot.
At 3.5 m or more, or near the sides, the radar's height reading becomes unreliable and falls are
missed. That is what happened in our 26 Nov tests.

---

## 5. Starting the system

1. Plug the radar into the laptop.
2. Close the TI Visualizer, UniFlash, or any other program using the COM ports.
3. Double-click **`radar_service/Start-Radar.cmd`**, or run `python bootstrap.py` inside `radar_service`.
   **Keep this window open.** It is the service. Press `Ctrl+C` in it to stop.
4. Open **<http://127.0.0.1:8765/>**. Press **Ctrl+F5** once to get the latest page, then **click
   anywhere on the page once**, because browsers only allow sound after a click.
5. Within about 10 s the top bar should stop saying *"Radar offline"*. Walk in front of the radar:
   a dot follows you, and pop-ups say *"Person N: Walking / Standing"*.

### If it does not work

| You see | Do this |
|---|---|
| `could not open port 'COMx'` | Wrong COM number in `config.json`, radar unplugged, or another program has the port. Close the Visualizer, or any second copy of `Start-Radar.cmd`. |
| `CFG command failed: sensorStart` or `sensorStop` | The radar is in a bad state. **Unplug the radar USB, wait 3 s, plug it back in.** The service retries every 5 s by itself. |
| `No complete radar frame for 6 seconds` | Same fix: replug. Also check that S3 is OFF. |
| Page stays "Radar offline" and the window shows no errors | Check that you opened `127.0.0.1:8765` and that only **one** service window is running. |
| "Missing serial" | `python -m pip install -r requirements.txt` with the same Python. |

**Restarting the service does not need a replug.** If the radar is already running, the service
keeps it as it is. You only need to replug after changing the `.cfg` file.

---

## 6. What the page shows

- **Room map:** the radar is at the bottom centre, with distance rings in metres. Each person is a
  dot with a 6 s trail.
  - Orange diamond: low / on the floor.
  - Red double ring: suspected fall.
- **Pop-ups (top right):** every posture change, such as *"Person 4: Sitting / bending"*,
  *"Lying down"*, *"Walking"*.
  - Postures are judged against each person's **own** standing height, so they work for any visitor
    after about 2 s of standing.
- **Fall alarm:** a large flashing red pop-up *"Fall detected"* (or *"On the floor too long"*),
  with a siren for 20 s.
  - The pop-up stays until someone presses **Acknowledge**.
  - **Sound on/off** is in the top bar.
- **Person cards** (right): position, height, posture, and fall-check details.
- **Event log:** every alarm (red) and every rejected check (grey: "lying down slowly", "crouch").
- **Test recording panel** (right column, above "People in view"): see section 8.

---

## 7. How the fall rule works now

The rule is `"rule": "floor_drop"` in `config.json → "fall"`. It uses the radar's height estimate for each
person, which reads about 1.5–1.8 m standing, 1.0–1.3 m sitting, and 0.05–0.6 m on the floor.

A **FALL alarm** needs all of these:
1. The person was **standing** in the last 8 s: their usual upright height is at least `min_standing_m` = **1.3 m**.
   A person who was already sitting or kneeling cannot "fall" by this rule.
2. From leaving their usual upright height to reaching the **floor** (≤ `max_low_height_m` = **0.85 m**)
   took at most `fall_max_duration_s` = **4 s**. Time when the radar could not see the person is not counted.
3. They are **still down `confirm_seconds` = 3 s later**, and while confirming their height is **really
   on the floor**: median of the last 1.5 s ≤ `floor_confirm_m` = **0.65 m**. They must also have dropped
   at least `min_drop_m` = **0.6 m** below their upright height. The alarm comes about 3–4 s after landing.
   Crouching or kneeling at about 0.8 m is not a fall.
4. They are not inside a `safe_zones` rectangle (e.g. a bed; empty by default).

Other outcomes:

| Situation | Result |
|---|---|
| Bending to pick something up, crouching or kneeling (stays above about 0.65 m, or back up within 3 s) | grey "crouch" note, **no alarm** |
| Lying down slowly (longer than 5 s, e.g. kneel, pause, lie) | grey "lying down (slow)" note, **no alarm** |
| …and then staying on the floor `floor_alert_s` = 30 s | **"On the floor too long" alarm** |
| Sitting on a chair or at a desk (stays above about 1.0 m) | nothing |
| Someone who was never seen upright (e.g. background, already low) | nothing |
| Radar replaces a person's track ID (it does this often) | **Stable person numbers:** a new radar track close to a person seen in the last **60 s** (`stable_ids` in `config.json`) gets that person's number, so pop-ups, cards and the fall rule keep one number per person |
| A new radar track's first **2 s** (`birth_grace_s`) | ignored: the radar starts new tracks near the floor and they climb to the real height |
| Height above `max_valid_height_m` = 2.05 m | ignored (reflections, or two people merged into one) |
| After an alarm | no new alarm for that person until they have been upright for 1.5 s (`recovery_seconds`) and 5 s have passed (`cooldown_seconds`) |

Detection area: `room_limit` = `[-2, 2, 0.3, 4.5]` (x from 2 m left to 2 m right, y from 0.3 m to 4.5 m
forward). Anyone outside it is ignored, which hides people working at the sides of the lab.

**Known limits** (say these honestly in the demo):
- Lowering yourself smoothly to the floor in under about 8 s, without a pause, also counts as a
  fall. For the "lying down, no alarm" demo, **kneel, pause about 5 s, then lie down**.
- The radar's height reading lags when someone moves quickly **away** from the radar. Fall
  **sideways or towards** the radar.
- If a person lies completely still, the radar may stop updating them (the height "freezes").
  The friend's first fall on 26 Nov was missed this way.
- The "How alerts are decided" text on the web page still describes the older rule.

To change a number: edit `config.json`, press `Ctrl+C` in the service window, and start
`Start-Radar.cmd` again. No replug is needed.

---

## 8. Test plan

### 8.1 How to record a test

1. In the **Test recording** panel choose the action, e.g. *Mimic a fall*.
2. Press **Start recording** (the panel turns red), then the tester does the action.
3. When they are standing again, press **Stop and save**.

Each run is saved as `radar_service/recordings/<action>_NN.jsonl` (`fall_01`, `fall_02`, …). It holds
every frame, every posture change and every alarm. Write a short note per run, e.g. *"fall_03: alarm
yes, ~3 s"*.

### 8.2 Before every test

The tester stands or walks at about 2 m for **10 s**, so the radar learns their height. Only one
person should be inside the detection area, and the observer stays outside it, at the side or behind
the radar.

### 8.3 The tests

| # | Panel action | Tester does | Repeat | Expected on the page |
|---|---|---|---|---|
| 1 | Walk around | Walk slowly at 1–3 m for 30 s | 1 | One dot, same ID the whole time, "Walking/Standing" pop-ups, no alarm |
| 2 | Sit on chair | Sit on the chair at 2 m, stay 10 s, stand up | 5 | "Sitting / bending", then "Standing", **no alarm** |
| 3 | Bend and pick up | Pick something up off the floor, stand up | 5 | "Sitting / bending", then "Standing", maybe a grey crouch note, **no alarm** |
| 4 | Mimic a fall | Stand on the mat edge, **drop onto the mat in 1–2 s** (knees → hip → side), falling **sideways**, stay down **10 s**, get up | 5 | Red double ring, then **"Fall detected" pop-up and siren about 3–4 s after landing**. Press Acknowledge. |
| 5 | Fall, get up, walk away | Fall, stay down 5 s, get up and walk | 3 | **Exactly one** alarm per fall |
| 6 | Lie down slowly and get up | Kneel, **pause 5 s**, lie down, stay 10 s, get up | 3 | "Lying down", grey "lying down (slow)" note, **no alarm** |
| 7 | Lie down slowly and stay | Same, but stay down 40 s | 2 | **"On the floor too long" alarm at 30 s** |
| 8 | Unplug radar | Pull the USB out for 10 s, plug back in | 1 | "Radar is not sending data" banner within about 3 s, then it recovers by itself |

**Pass marks for the demo:** at least 4 of 5 falls detected, and **0 alarms** in tests 1, 2, 3 and 6.

**Safety:** always fall onto the mat, knees and hips first, and protect the head.

---

## 9. Checking a test afterwards (no radar needed)

Replay recordings through the current rule in `config.json`:

```powershell
cd radar_service
python replay_recording.py recordings\fall_01.jsonl
python replay_recording.py test_recordings\*.jsonl
```

It prints every alarm or rejected check the rule **would** raise, with the drop size, the time it took,
how low the person got, and how long the radar lost them. It uses a temporary database, so it never
touches the real alert history.

Results for the three 26 Nov recordings with the current settings: **2 of 4 falls detected, 0 false
alarms**. Missed: the "height froze" case from section 7, and a fall about 4 m away where the person read only
1.2 m when standing (below `min_standing_m`). Keep the mat at 2–2.5 m.

**Tuning loop:**
1. Record a test.
2. Replay it.
3. Change one number in `config.json → fall`.
4. Replay again.
5. Restart the service and test live.

Change **one** number at a time and write down what you changed.

---

## 10. Automatic tests

```powershell
cd radar_service
python -m unittest discover -s tests
node tests\test_frontend.cjs
node tests\test_frontend_i18n.cjs
node tests\test_frontend_kinds.cjs
```

All of them must pass before you push. `tests/test_floor_drop.py` holds the scenarios for the current
fall rule; add a case there when you find a new situation.

---

## 11. Working with Git

- Always run `git pull` before you start changing anything.
- Commit small steps with a clear message and push. Never use `git push --force`.
- Test recordings in `radar_service/recordings/` are **not** uploaded (they are in `.gitignore`). To
  share a useful recording, copy it into `radar_service/test_recordings/` with a descriptive name.
- Web page text lives in `web/i18n.js` and must exist in **both** Chinese and English (a test checks this).

---

## 12. Open problems and next steps

1. Run the test plan in section 8 with the mat at 2–2.5 m, centred, and record every run.
2. If falls are still missed, replay those recordings. Check what `low` height and `took` time were
   printed, and adjust `max_low_height_m` or `fall_max_duration_s`.
3. The "height freezes when lying still" problem: a possible fix is to measure height from the raw
   radar points near the person. The service already logs this as `height_pts_m` in recordings,
   but it is not used for alarms yet.
4. Update the "How alerts are decided" text on the page to describe the `floor_drop` rule.
