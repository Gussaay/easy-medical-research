// Public encryption key for this one requested, read-only validation.
import {readFileSync} from 'node:fs';
import {randomBytes,createCipheriv,publicEncrypt,constants} from 'node:crypto';
const pub = `-----BEGIN PUBLIC KEY-----
MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAoFrFN8FoYivIbDGwM5v4
DP5mgswLXzvaJJUV4ZGBorZhQhhh7JhQ+tAwd71oiFQ+KRaxHHISg3//RzcJq+/P
SlgDDNmNWO087tbYwPkpzn9XzhMzX4vIlFldFAJo1hfAtsXJ/5RGg9rI6WPGd+cq
ILB98IOQE3gm6EkohiToianBrbIo1JtBivIoHhqyW2LSMItefzHG/0quZOrIwoDU
5uEFSE/5uTk/pjBlX1QELTr7GRJAhsz0u4zrY1OVRea9QuD7X+9u1hdnrdbin0z9
RxUNMcp5p/wgKbM4mg5hMcINLYHZcAkwupsk6qHBUmy4gn9yCwSG2iq14wQm2N/Z
A2BjFabVR0zGXXdvygMwv9HD6s8L89jkmNnkLagn+3YMHmdO8bGo+shkTIB8UZ4q
kRyPHm1bkEAwLAgshuRGfGR6DKJZI+luPj/+YH4DJ/N3BcMj/6J+/ba50hap0Ri1
N3UzQD1L/pCtMFf34UXHBBNfeVVPHvTLVq1ogufo4jzvAgMBAAE=
-----END PUBLIC KEY-----
`;
const payload=readFileSync(process.argv[2]);
const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
const encrypted=Buffer.concat([cipher.update(payload),cipher.final()]);
const wrapped=publicEncrypt({key:pub,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},key);
console.log('PILOT_ENCRYPTED '+Buffer.from(JSON.stringify({wrapped:wrapped.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:encrypted.toString('base64')})).toString('base64'));
