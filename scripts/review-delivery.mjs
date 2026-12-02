import {readFileSync} from "node:fs";
import {reviewDelivery, fitSurveyGrid} from "../src/site/delivery-review.js";

try {
  const fit = process.argv[2] === "--fit";
  if (process.argv.length !== (fit ? 4 : 3)) throw new Error("Usage: npm run review:delivery -- [--fit] input.json");
  const input = JSON.parse(readFileSync(process.argv[fit ? 3 : 2], "utf8"));
  const report = fit ? fitSurveyGrid(input) : reviewDelivery(input);
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.findings?.length ? 1 : 0;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
