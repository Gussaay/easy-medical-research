// Test-only guard: no sockets to external hosts, including production Firebase.
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns';
const allowed = h => !h || ['localhost','127.0.0.1','::1','::ffff:127.0.0.1'].includes(String(h).toLowerCase());
function hostOf(args) {
  let a=args[0];
  if (Array.isArray(a)) a=a[0];
  if (a && typeof a==='object') return a.host || a.hostname || (a.path ? undefined : 'localhost');
  if (typeof a==='number') return typeof args[1]==='string'?args[1]:'localhost';
  if (typeof a==='string') return undefined; // Unix socket path
}
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){const host=hostOf(args);if(!allowed(host))throw new Error('Tests prohibit external socket connection to '+host);return connect.apply(this,args)};
const tlsConnect=tls.connect;
tls.connect=function(...args){const host=hostOf(args);if(!allowed(host))throw new Error('Tests prohibit external TLS connection to '+host);return tlsConnect.apply(this,args)};
for(const key of ['lookup','resolve','resolve4','resolve6']){
 const old=dns[key]; if(typeof old!=='function')continue;
 dns[key]=function(host,...args){if(!allowed(host))throw new Error('Tests prohibit external DNS for '+host);return old.call(this,host,...args)};
}
const originalFetch=globalThis.fetch;
globalThis.fetch=async function(input,...args){
 const u=new URL(typeof input==='string'?input:input?.url||String(input),'http://localhost');
 if(!allowed(u.hostname))throw new Error('Tests prohibit external fetch to '+u.hostname);
 return originalFetch.call(this,input,...args);
};
