@echo off
rem Group 2: run only the LD6003 vital-signs radar + web page (no TI radar needed).
rem Port is set in config.json -> "vitals" -> "port". Close any other serial program first.
cd /d "%~dp0"
python -c "import serial" 2>nul || python -m pip install pyserial
start "" "http://127.0.0.1:8765/vitals.html"
python service.py --vitals-only
pause
