// Run offline on the owner's approved private ZIP. Does not contact Firebase.
import {readFileSync} from 'node:fs';
import {parseCourseZip} from '../src/lib/fullBookCourse.js';
if(!process.argv[2])throw Error('Usage: node scripts/validate-private-course.mjs /path/to/private.zip');
const {report,pkg}=parseCourseZip(new Uint8Array(readFileSync(process.argv[2])));
console.log(JSON.stringify({title:pkg.course?.title,...report},null,2));
if(!report.valid)process.exitCode=1;
