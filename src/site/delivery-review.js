// Evidence review only. All coordinates and residual tolerances in metres.
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const positive = value => Number.isFinite(value) && value > 0;
const fieldsPresent = (record, fields) => fields.every(key => nonempty(record?.[key]));
const xyz = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

export function reviewDelivery(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Expected a delivery manifest object");
  const findings = [];
  const hold = (group, owner, message) => findings.push({group, owner, message});
  const survey = input.survey || {};
  const checks = [];
  if (!fieldsPresent(survey, ["horizontalCrs", "verticalDatum", "benchmarkId", "benchmarkRecord", "demarcationRecord", "surveyRevision", "surveyor"])) {
    hold("survey", "Project surveyor", "Supply the CRS, vertical datum, benchmark tie, signed boundary record and survey revision.");
  }
  if (!positive(survey.horizontalToleranceM) || !positive(survey.verticalToleranceM)) {
    hold("survey", "Project surveyor", "Record the project-approved horizontal and vertical tolerances in metres.");
  }
  if (!Array.isArray(survey.checkpoints) || !survey.checkpoints.length) {
    hold("survey", "Project surveyor", "Supply independent, field-observed check coordinates and coordinates read back from the export.");
  } else {
    const seen = new Set();
    for (const point of survey.checkpoints) {
      if (!fieldsPresent(point, ["id", "record"]) || point.source !== "field" || point.independent !== true ||
          seen.has(point.id) || !xyz(point.measuredENZ) || !xyz(point.exportedENZ)) {
        hold("survey", "Project surveyor", "Invalid, duplicate or non-independent field check: " + (point?.id || "(missing ID)"));
        continue;
      }
      seen.add(point.id);
      const [de, dn, dz] = point.exportedENZ.map((v, i) => v - point.measuredENZ[i]);
      const horizontalM = Math.hypot(de, dn), verticalM = Math.abs(dz);
      checks.push({id: point.id, horizontalM, verticalM});
      if (horizontalM > survey.horizontalToleranceM || verticalM > survey.verticalToleranceM) hold("survey", "Project surveyor", "Export residual exceeds tolerance at " + point.id);
    }
  }
  if (!nonempty(input.modelExchange)) hold("model", "BIM coordinator", "Identify the federated model exchange revision.");
  if (!nonempty(input.drawingRevision)) hold("drawings", "Drawing lead", "Identify the drawing revision independently.");
  const assessRuns = (key, group, owner, fields) => {
    const runs = input[key];
    if (!Array.isArray(runs) || !runs.length) return hold(group, owner, "Supply a scoped run or a documented applicability decision.");
    for (const run of runs) {
      if (run?.status === "not-applicable" && fieldsPresent(run, ["scope","reason","approvedBy","record"]) && nonempty(input.modelExchange) && run.modelExchange === input.modelExchange) continue;
      if (!fieldsPresent(run, ["scope","record","reviewer",...fields]) || run.status !== "passed" || !nonempty(input.modelExchange) || run.modelExchange !== input.modelExchange ||
          (group === "coordination" && run.openBlocking !== 0)) hold(group, owner, "Missing, superseded or unresolved run for " + (run?.scope || "(unspecified scope)"));
    }
  };
  assessRuns("clashRuns", "coordination", "Discipline coordinators", ["ruleSet","tolerance","coverage"]);
  assessRuns("simulationRuns", "simulation", "Simulation lead", ["method","inputs","acceptance","result"]);
  const sheets = input.sheets;
  if (!Array.isArray(sheets) || !sheets.length) hold("drawings", "Drawing lead", "Supply the package sheet register.");
  else {
    const ids = new Set();
    for (const sheet of sheets) {
      const id = sheet?.id || "(missing sheet ID)";
      if (!nonempty(sheet?.id) || ids.has(id) || !nonempty(input.drawingRevision) || sheet.revision !== input.drawingRevision) hold("drawings", "Drawing lead", "Check sheet identity and revision: " + id);
      ids.add(id);
      for (const key of ["location","setout","level","material","interface","inspection"]) {
        if (!nonempty(sheet?.[key])) hold("drawings", sheet?.owner || "Drawing lead", id + " needs a drawing or schedule reference for " + key);
      }
    }
  }
  return {status: findings.length ? "hold" : "ready-for-professional-review", modelExchange: input.modelExchange ?? null,
    drawingRevision: input.drawingRevision ?? null, checks, findings};
}

// Least-squares 2D similarity for metre inputs. Independent checks belong outside the fit.
export function fitSurveyGrid(pairs) {
  if (!Array.isArray(pairs) || pairs.length < 2) throw new TypeError("Supply at least two paired control stations");
  const ids = new Set();
  const validPair = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  for (const pair of pairs) {
    if (!nonempty(pair?.id) || ids.has(pair.id) || !validPair(pair.local) || !validPair(pair.map)) throw new TypeError("Invalid control pair");
    ids.add(pair.id);
  }
  const mean = (key, axis) => pairs.reduce((sum,p) => sum + p[key][axis],0) / pairs.length;
  const x0=mean("local",0), y0=mean("local",1), e0=mean("map",0), n0=mean("map",1);
  let dot=0, cross=0, spread=0;
  for (const p of pairs) {
    const x=p.local[0]-x0, y=p.local[1]-y0, e=p.map[0]-e0, n=p.map[1]-n0;
    spread += x*x + y*y;
    dot += x*e + y*n;
    cross += x*n - y*e;
  }
  if (spread === 0) throw new RangeError("Coincident local stations");
  const a=dot/spread, b=cross/spread, scale=Math.hypot(a,b);
  if (!Number.isFinite(scale) || scale === 0) throw new RangeError("Degenerate survey transform");
  const east=e0-a*x0+b*y0, north=n0-b*x0-a*y0;
  const residuals=pairs.map(({id,local:[x,y],map:[e,n]}) => ({id, residualM:Math.hypot(east+a*x-b*y-e,north+b*x+a*y-n)}));
  return {east,north,a,b,scale,gridRotationDeg:Math.atan2(b,a)*180/Math.PI,residuals,
    rmsM:Math.sqrt(residuals.reduce((s,r)=>s+r.residualM**2,0)/pairs.length)};
}
