// Explicit CI/test-only fixture acquisition. Never imported by the application.
import fs from 'node:fs';import {createHash} from 'node:crypto';
const url='https://media.githubusercontent.com/media/RenderKit/oidn-weights/28883d1769d5930e13cf7f1676dd852bd81ed9e7/rt_hdr_alb_nrm_small.tza';
const sha='980ea307e7825cae23ed8b1addf8de62ece84b61094795a5631ebf1c91b2e1a7';
const response=await fetch(url);if(!response.ok)throw Error('OIDN fixture download failed: '+response.status);const bytes=Buffer.from(await response.arrayBuffer());if(createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('OIDN fixture SHA-256 mismatch');fs.writeFileSync(process.argv[2]||'/tmp/bimja-oidn.tza',bytes);console.log('Verified pinned Apache-2.0 OIDN auxiliary HDR small weights',sha);
