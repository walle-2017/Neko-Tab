// Password-encrypted local-only migration format; no token or secret leaves the browser.
const FORMAT='neko-tab-migration'
const ITERATIONS=600_000
const MAX_BYTES=48*1024*1024
const aad=new TextEncoder().encode(FORMAT+':1:PBKDF2-SHA256:600000:AES-256-GCM')
interface Envelope {format:typeof FORMAT;schemaVersion:1;kdf:'PBKDF2-SHA256';iterations:600000;cipher:'AES-256-GCM';salt:string;iv:string;ciphertext:string}
function b64(bytes:Uint8Array):string{
  const chunks:string[]=[]
  for(let i=0;i<bytes.length;i+=8192)chunks.push(String.fromCharCode(...bytes.subarray(i,i+8192)))
  return btoa(chunks.join(''))
}
function unb64(value:unknown,max:number):Uint8Array{
  if(typeof value!=='string'||value.length>Math.ceil(max/3)*4||!value.length||value.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw new Error('Invalid migration encryption envelope')
  const raw=atob(value)
  if(raw.length>max)throw new Error('Migration file exceeds size limit')
  return Uint8Array.from(raw,c=>c.charCodeAt(0))
}
async function key(password:string,salt:Uint8Array):Promise<CryptoKey>{
  if(!password.length||password.length>1024)throw new Error('Enter a backup password (1–1024 characters)')
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function encryptMigration(payload:unknown,password:string):Promise<Envelope>{
  if(password.length<12||password.length>1024)throw new Error('Migration password must contain 12–1024 characters')
  const data=new TextEncoder().encode(JSON.stringify(payload))
  if(data.length>MAX_BYTES)throw new Error('Migration data exceeds 48 MB')
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},await key(password,salt),data)
  return {format:FORMAT,schemaVersion:1,kdf:'PBKDF2-SHA256',iterations:ITERATIONS,cipher:'AES-256-GCM',salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(ciphertext))}
}
export async function decryptMigration(raw:unknown,password:string):Promise<unknown>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid migration file')
  const v=raw as Partial<Envelope>
  if(v.format!==FORMAT||v.schemaVersion!==1||v.kdf!=='PBKDF2-SHA256'||v.iterations!==ITERATIONS||v.cipher!=='AES-256-GCM')throw new Error('Unsupported migration encryption format')
  const salt=unb64(v.salt,16),iv=unb64(v.iv,12),ciphertext=unb64(v.ciphertext,MAX_BYTES+16)
  if(salt.length!==16||iv.length!==12||ciphertext.length<16)throw new Error('Invalid migration encryption envelope')
  const derived=await key(password,salt)
  try{
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},derived,ciphertext)
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain))
  }catch{throw new Error('Incorrect migration password or damaged file')}
}
