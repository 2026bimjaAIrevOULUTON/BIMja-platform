import {reviewDelivery,fitSurveyGrid} from "../src/site/delivery-review.js";
const good = {
  modelExchange:"M4", drawingRevision:"C2",
  survey:{horizontalCrs:"example projected CRS", verticalDatum:"example local datum", benchmarkId:"BM1", benchmarkRecord:"levelling log", demarcationRecord:"signed boundary", surveyRevision:"S2", surveyor:"survey lead", horizontalToleranceM:0.02, verticalToleranceM:0.01,
    checkpoints:[{id:"CK1",record:"independent station log",source:"field",independent:true,measuredENZ:[100,200,50],exportedENZ:[100.003,200.004,50.001]}]},
  clashRuns:[{scope:"structure and ducts",record:"C1",reviewer:"coordinator",ruleSet:"R1",tolerance:"10 mm",coverage:"levels 1–3",modelExchange:"M4",openBlocking:0,status:"passed"}],
  simulationRuns:[{scope:"gravity drainage",record:"S1",reviewer:"engineer",method:"network solution",inputs:"network rev 2",acceptance:"project brief 4",result:"calc 2",modelExchange:"M4",status:"passed"}],
  sheets:[{id:"D1",revision:"C2",location:"grid A-1",setout:"D1/1",level:"D1/2",material:"spec 3",interface:"D2/1",inspection:"ITP-1"}]
};
const expect = (ok, name) => { if (!ok) throw new Error(name); };
const valid = reviewDelivery(good);
expect(valid.status === "ready-for-professional-review" && Math.abs(valid.checks[0].horizontalM - 0.005) < 1e-9, "valid independent coordinates");
const cases = [
  ["empty manifest", a => Object.keys(a).forEach(k => delete a[k])],
  ["map only", a => a.survey.checkpoints[0].source = "map"],
  ["duplicate", a => a.survey.checkpoints.push(a.survey.checkpoints[0])],
  ["axis swap", a => a.survey.checkpoints[0].exportedENZ = [200,100,50]],
  ["height mismatch", a => a.survey.checkpoints[0].exportedENZ[2] += 1],
  ["no benchmark", a => delete a.survey.benchmarkRecord],
  ["stale clash", a => a.clashRuns[0].modelExchange = "M1"],
  ["open clash", a => a.clashRuns[0].openBlocking = 1],
  ["no simulation", a => a.simulationRuns = []],
  ["no inspection", a => a.sheets[0].inspection = ""],
  ["wrong sheet revision", a => a.sheets[0].revision = "C1"],
  ["null checkpoint", a => a.survey.checkpoints = [null]],
  ["no tolerances", a => delete a.survey.verticalToleranceM],
  ["unapproved exemption", a => a.simulationRuns = [{status:"not-applicable"}]]
];
for (const [name, change] of cases) {
  const input = JSON.parse(JSON.stringify(good)); change(input);
  expect(reviewDelivery(input).status === "hold", name);
}

const points=[{id:"P1",local:[0,0],map:[100,200]},{id:"P2",local:[5,0],map:[100,205]},{id:"P3",local:[0,5],map:[95,200]}];
const fit = fitSurveyGrid(points);
expect(Math.abs(fit.scale-1)<1e-12 && Math.abs(fit.gridRotationDeg-90)<1e-10 && fit.rmsM<1e-10, "rotation scale translation");
for (const bad of [[],[points[0],points[0]],[points[0],{...points[1],local:[0,0]}]]) {
  let threw=false; try { fitSurveyGrid(bad); } catch { threw=true; } expect(threw,"degenerate control");
}
