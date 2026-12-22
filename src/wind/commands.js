// Wind on the building, headless. The solver loads only when it is asked for, so it costs nothing on first load.
export function installWind(bus) { bus.register("wind_study", (a) => import("./run.js").then((m) => m.windStudy(bus, a)), { kind: "read" }); return bus; }
