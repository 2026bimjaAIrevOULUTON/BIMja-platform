// The wind tunnel runs off the main thread (anything over 50 ms belongs in a worker).
import { setupTunnel, runTunnel } from "./study.js";
self.onmessage = ({ data: job }) => {
  try { const grid = setupTunnel(job, job.options); self.postMessage({ grid });
    const sim = runTunnel(grid, { onFrame: (frame) => self.postMessage({ frame }, [frame.vel.buffer, frame.cp.buffer]) }); self.postMessage({ sim });
  } catch (e) { self.postMessage({ error: String(e.message || e), code: e.code }); }
};
