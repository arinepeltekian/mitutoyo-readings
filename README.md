# Mitutoyo Live Readings

A Windows desktop dashboard for collecting readings from a Mitutoyo Digimatic gauge through a USB-ITN adapter. It requests a reading about once per second by default, displays the latest value and a trend chart, and saves measurements to a local SQLite database. No button press, Excel installation, or USB-ITPAK license dongle is required.

## Requirements

- Windows with Windows PowerShell
- Python 3 with Tkinter, as included in the standard Windows Python installer
- A compatible Mitutoyo gauge and USB-ITN cable connected to the PC
- Mitutoyo's USB-ITN virtual COM port (VCP) driver, available in the [official USB-ITPAK download](https://www2.mitutoyo.co.jp/eng/contact/products/usb-itpak/). The driver is in `Drivers\USB-ITN` in the extracted download. Follow Mitutoyo's driver installation instructions. The driver is distributed by Mitutoyo.

## Launch the dashboard

1. Connect and power on the gauge. In Windows Device Manager, look under **Ports (COM & LPT)** for **USB-ITN**. The dashboard defaults to **COM3**, the port used on the original setup. If Windows assigns a different port, edit both COM3 references in `Mitutoyo-dashboard.pyw` and the default `$Port` in `Read-Mitutoyo.ps1`.
2. Close any app or script already using the gauge's COM port.
3. Double-click `Mitutoyo-dashboard.pyw`, or run `py .\Mitutoyo-dashboard.pyw` from the project folder.
4. Enter a **Target** to see signed deviation (reading minus target). Enter a **± Tolerance** to see whether the reading is in range. Use the same units shown on the gauge. The gauge response does not identify the unit, and deviation does not establish instrument accuracy without a known reference.

The chart shows the most recent 60 saved readings. Closing the terminal has no effect when the dashboard was launched independently. Closing the dashboard stops collection. Reopening it resumes logging to the same database.

## Browser dashboard

While the desktop logger is running, start `py .\Web-dashboard.py` and open [the local browser dashboard](http://127.0.0.1:8765/). The browser view refreshes from the same database and shows the latest reading, capture time, and 60-point trend. Target and tolerance are calculated locally by each browser. The web server listens on loopback and provides read-only access to recent readings.

## Read from PowerShell

Use the stand-alone reader for diagnostics or to integrate the gauge with another tool. Stop the dashboard first so the COM port is available.

```powershell
.\Read-Mitutoyo.ps1 -Port COM3 -Count 3
.\Read-Mitutoyo.ps1 -Port COM3 -IntervalSeconds 2
```

The first command prints three readings. The second prints readings until you press **Ctrl+C**. The stand-alone reader prints values to the console. The dashboard handles database logging.

## Measurement storage

The dashboard creates `measurements.sqlite3` next to the scripts. Its `readings` table contains an integer ID, a timestamp with the local UTC offset, and the measurement as decimal text to preserve the reported precision. The database and terminal captures are excluded from Git.

To make a file backup, close the dashboard and copy the SQLite file. Keep the project folder writable so the dashboard can append new measurements.

## How it works

`Read-Mitutoyo.ps1` opens the adapter's virtual serial port and sends the USB-ITN measurement request (ASCII `1` followed by carriage return). It parses the adapter's response and prints the value. The Python dashboard starts that reader as a background process, records each reading in SQLite, and refreshes the display.
