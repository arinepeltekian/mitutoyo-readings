import queue
import sqlite3
import subprocess
import threading
import time
import tkinter as tk
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from tkinter import ttk


FOLDER = Path(__file__).resolve().parent
DATABASE = FOLDER / "measurements.sqlite3"


class Dashboard(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Mitutoyo Live Readings")
        self.geometry("880x630")
        self.minsize(670, 530)
        self.configure(bg="#edf2f5")
        self.db = sqlite3.connect(DATABASE)
        self.db.execute("PRAGMA journal_mode = WAL")
        self.db.execute("""CREATE TABLE IF NOT EXISTS readings (
            id INTEGER PRIMARY KEY,
            captured_at TEXT NOT NULL,
            value TEXT NOT NULL
        )""")
        self.db.commit()
        self.saved = self.db.execute("SELECT COUNT(*) FROM readings").fetchone()[0]
        self.recent = self.db.execute(
            "SELECT value FROM readings ORDER BY id DESC LIMIT 60"
        ).fetchall()[::-1]
        self.latest = None
        self.last_reading = None
        self.events = queue.SimpleQueue()

        frame = ttk.Frame(self, padding=22)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text="Mitutoyo Live Readings", font=("Segoe UI", 21, "bold")).pack(anchor="w")
        self.status = ttk.Label(frame, text="Connecting to USB-ITN on COM3…")
        self.status.pack(anchor="w", pady=(0, 16))
        self.reading = ttk.Label(frame, text="Waiting for a reading", font=("Segoe UI", 28))
        self.reading.pack(anchor="w")
        self.deviation = ttk.Label(frame, text="Enter a target to show live deviation.")
        self.deviation.pack(anchor="w", pady=(0, 14))

        settings = ttk.Frame(frame)
        settings.pack(fill="x")
        self.target = self.add_field(settings, "Target")
        self.tolerance = self.add_field(settings, "± Tolerance")
        ttk.Label(settings, text="Use the gauge’s displayed units").pack(side="left", padx=8)
        ttk.Label(frame, text="Last 60 saved readings", font=("Segoe UI", 12, "bold")).pack(
            anchor="w", pady=(20, 4)
        )
        self.chart = tk.Canvas(frame, bg="#fff", highlightthickness=0)
        self.chart.pack(fill="both", expand=True)
        self.chart.bind("<Configure>", lambda _: self.update_chart())
        self.count = ttk.Label(frame)
        self.count.pack(anchor="w", pady=(10, 0))
        self.update_count()

        self.reader = subprocess.Popen(
            ["powershell.exe", "-NoProfile", "-File", str(FOLDER / "Read-Mitutoyo.ps1")],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            errors="replace",
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        threading.Thread(target=self.receive, daemon=True).start()
        self.protocol("WM_DELETE_WINDOW", self.close)
        self.after(100, self.process_events)

    def add_field(self, parent, label):
        ttk.Label(parent, text=label).pack(side="left")
        field = tk.StringVar()
        ttk.Entry(parent, textvariable=field, width=12).pack(side="left", padx=(6, 16))
        field.trace_add("write", lambda *_: self.update_deviation())
        return field

    def receive(self):
        for line in self.reader.stdout:
            raw = line.strip()
            if not raw:
                continue
            try:
                value = Decimal(raw)
                if value.is_finite():
                    timestamp = datetime.now().astimezone().isoformat(timespec="milliseconds")
                    self.events.put(("reading", (timestamp, raw)))
                    continue
            except InvalidOperation:
                pass
            self.events.put(("status", raw))
        code = self.reader.wait()
        self.events.put(("status", f"Reader stopped (exit code {code})."))

    def process_events(self):
        changed = False
        while not self.events.empty():
            event, data = self.events.get()
            if event == "reading":
                timestamp, raw = data
                try:
                    with self.db:
                        self.db.execute(
                            "INSERT INTO readings (captured_at, value) VALUES (?, ?)",
                            (timestamp, raw),
                        )
                except sqlite3.Error as error:
                    self.reader.terminate()
                    self.status.configure(text=f"Logging stopped: {error}")
                    return
                self.last_reading = time.monotonic()
                self.latest = Decimal(raw)
                self.recent.append((raw,))
                self.recent = self.recent[-60:]
                self.saved += 1
                self.reading.configure(text=raw)
                self.status.configure(text="Live · USB-ITN (COM3)")
                changed = True
            else:
                self.status.configure(text=data)
        if changed:
            self.update_count()
            self.update_deviation()
            self.update_chart()
        elif self.last_reading and time.monotonic() - self.last_reading > 4:
            self.reading.configure(text=f"{self.latest} · last reading")
            self.deviation.configure(text="Waiting for a fresh reading.")
        self.after(100, self.process_events)

    def update_count(self):
        self.count.configure(text=f"{self.saved:,} readings saved · {DATABASE.name}")

    def update_deviation(self):
        if self.latest is None:
            return
        if time.monotonic() - self.last_reading > 4:
            self.deviation.configure(text="Waiting for a fresh reading.")
            return
        target_text = self.target.get().strip()
        if not target_text:
            self.deviation.configure(text="Enter a target to show live deviation.")
            return
        try:
            target = Decimal(target_text)
            tolerance_text = self.tolerance.get().strip()
            tolerance = Decimal(tolerance_text) if tolerance_text else None
            if not target.is_finite() or (
                tolerance is not None and (not tolerance.is_finite() or tolerance < 0)
            ):
                raise InvalidOperation
            error = self.latest - target
        except InvalidOperation:
            self.deviation.configure(text="Enter a numeric target and a nonnegative tolerance.")
            return
        label = f"Deviation from target  {error:+f}"
        if tolerance is not None:
            result = "Within tolerance" if abs(error) <= tolerance else "Outside tolerance"
            label += f"    ·    {result}"
        self.deviation.configure(text=label)

    def update_chart(self):
        self.chart.delete("all")
        if not self.recent:
            return
        values = [Decimal(row[0]) for row in self.recent]
        low, high = min(values), max(values)
        width = self.chart.winfo_width()
        height = self.chart.winfo_height()
        left, right = 100, max(101, width - 20)
        top, bottom = 20, max(21, height - 20)
        for y in (top, (top + bottom) / 2, bottom):
            self.chart.create_line(left, y, right, y, fill="#dce6eb")
        if low == high:
            self.chart.create_text(left - 9, (top + bottom) / 2, text=str(low), anchor="e")
        else:
            self.chart.create_text(left - 9, top, text=str(high), anchor="e")
            self.chart.create_text(left - 9, bottom, text=str(low), anchor="e")
        points = []
        for index, value in enumerate(values):
            x = left + (right - left) * index / max(len(values) - 1, 1)
            fraction = float((value - low) / (high - low)) if high != low else 0.5
            points.extend((x, bottom - (bottom - top) * fraction))
        if len(points) > 2:
            self.chart.create_line(*points, fill="#007d74", width=2)
        x, y = points[-2:]
        self.chart.create_oval(x - 4, y - 4, x + 4, y + 4, fill="#007d74", outline="")

    def close(self):
        if self.reader.poll() is None:
            self.reader.terminate()
        self.reader.wait()
        self.db.close()
        self.destroy()


if __name__ == "__main__":
    Dashboard().mainloop()
