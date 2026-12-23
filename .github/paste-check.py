"""Pastes a script into a real Windows PowerShell console window, the way a person does, and prints what the window shows."""
import re, sys, time
from winpty import PtyProcess
text = open(sys.argv[1], encoding="ascii").read().replace("\r\n", "\n").replace("\n", "\r")
p = PtyProcess.spawn("powershell.exe -NoLogo -NoProfile", dimensions=(400, 250))
time.sleep(5)
start = time.time()
for i in range(0, len(text), 1000): p.write(text[i:i + 1000])
p.write("\r")
out = ""
while time.time() - start < 420 and "into the chat" not in out.split("BIMja PC check")[-1][30:]:
    try: out += p.read(4096)
    except EOFError: break
    out = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07", "", out)
print(f"pasted and finished in {time.time() - start:.0f} s")
print(out[out.rfind("Checking this PC for BIMja"):])
p.terminate(force=True)
