// Public encryption key for the independent-question validation (1 Jan 2027).
import {readFileSync} from 'node:fs';
import {randomBytes,createCipheriv,publicEncrypt,constants} from 'node:crypto';
const pub = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAp2DdGTqXrOFvUoIOx0G0
KufI5Fz5G2gn9hIyN7eXZwylcaEZ70WwgqbCRRnET8ndj0JMEwG6iqbEAt3vU6al
gXPPSdg2GUjgi6Pc72UVU1bWKFEfkwsk8UUFZpxaJ2id+12HR0EhyknA8MZCfqLq
Ybp2O0WJBMFClmrukP5GLkmiz2wcQ4sOLV4nos3FN+YJop13zLmW4cRHsH8p5wlY
wlj3Ecp2edTPW5BV1wi+DBqMfL2YQEAtNiR4WrGGGB8kBnxnEIacbeFyD7hofdKr
QUM+g0L7QSagh8GwtqL1x0tgPp2NH3rNc1gl+Dwf4H8xlrnYpM8fr+nWfGvtN8y2
A/33BATPQ7WZufM7SBKx6sAwaDh1TTS/1QQ81O8cmI/WQrVjDdh1BoRTlOgmlBMT
oQvq22jVCfY8cHUwuSWpNtVu7qdWYqq7YCeII0d5qMqOHqtn78ytFjTyuRiopv3h
wLw7s4wb4KZunHJ1cRmgxtV4B5GTzIpdpUJNPguw17o1AgMBAAE=
-----END PUBLIC KEY-----
`;
const payload=readFileSync(process.argv[2]);
const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
const encrypted=Buffer.concat([cipher.update(payload),cipher.final()]);
const wrapped=publicEncrypt({key:pub,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
console.log('PILOT_ENCRYPTED '+Buffer.from(JSON.stringify({wrapped:wrapped.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:encrypted.toString('base64')})).toString('base64'));
