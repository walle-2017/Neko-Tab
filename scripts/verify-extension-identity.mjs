import {readFileSync} from 'node:fs'
import {createHash,createPublicKey} from 'node:crypto'
const source=JSON.parse(readFileSync('public/manifest.json','utf8'))
const built=JSON.parse(readFileSync('dist/manifest.json','utf8'))
const expectedId='ofgfjbbkfncdokidpcbdlcbccmpjjhfp'
const der=Buffer.from(source.key,'base64')
const publicKey=createPublicKey({key:der,format:'der',type:'spki'})
if(!publicKey.export({format:'der',type:'spki'}).equals(der))throw new Error('Invalid project public key')
const id=createHash('sha256').update(der).digest('hex').slice(0,32).replace(/[0-9a-f]/g,c=>String.fromCharCode(97+parseInt(c,16)))
if(id!==expectedId||built.key!==source.key)throw new Error('Default build extension identity changed; explicit migration required')
console.log('Verified stable Chromium extension ID: '+id)
