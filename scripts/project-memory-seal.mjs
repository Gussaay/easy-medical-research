// Encrypt aggregate benchmark metrics before logging to the public CI.
import {readFileSync} from 'node:fs';
import {randomBytes,createCipheriv,publicEncrypt,constants} from 'node:crypto';
const pub=`-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAoizak07Wa8aCFPw9yC01
Aie90Q/njp0stEf537dNhbiWzGhMuoEtsCO8+THTCRGmzDlf8cY0VjggYs/+52w8
sIzW6u2zTmEUHDmxIgt8fFBF3OuDH5IU//pnvdJBVS3X+W7K6m1mg/6dQaRd56QR
w652SnYuIgFGg7RnSNtB0Hb8AGfYY9QiN2+YmVlXmgYAt09Qj41e1LLQoeQhbJhF
0EI47xnejXqEB1y4CQZpBf/Zlvll31xdH8MbIJyzDPo6b198mWK3h7bJG7cB31Xz
MXb8TyNXGFtd9kOvSBDde/DPnYqX03yBqoZ8/NjbF1nOI1N7FebLAn6UUXSHDb0V
7jFRTgMkayFHJpZ91KbIFY0evAPqbWLRGPp4USoHm/fMwgeyvXPtT/zCVe1xTbBG
2kJWVR2EZ/AMLckEmtH24brs01DxE3NnWy3EdJDCM3Oih/pqjg7KKWyU0S+R0BYm
q3vNzfzj3L1xs7hdGgpD1jzNvZNImTvMZcB3g0aI5L+bAgMBAAE=
-----END PUBLIC KEY-----
`;
const bytes=readFileSync(process.argv[2]);
const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
const ciphertext=Buffer.concat([cipher.update(bytes),cipher.final()]);
const wrapped=publicEncrypt({key:pub,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
console.log('MEMORY_PILOT_ENCRYPTED '+Buffer.from(JSON.stringify({wrapped:wrapped.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')})).toString('base64'));
