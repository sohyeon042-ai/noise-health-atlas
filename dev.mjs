import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import worker from './dist/server/index.js';
const port=Number(process.env.PORT||4173);
try{
 const lines=(await readFile(new URL('./.env',import.meta.url),'utf8')).split(/\r?\n/);
 for(const line of lines){
  const match=line.trim().match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
  if(!match||match[1]!=='DATA_GO_KR_SERVICE_KEY'||process.env[match[1]])continue;
  let value=match[2].trim();
  if(value.length>=2&&((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'"))))value=value.slice(1,-1);
  process.env[match[1]]=value;
 }
}catch(error){if(error.code!=='ENOENT')throw error;}
const env={DATA_GO_KR_SERVICE_KEY:process.env.DATA_GO_KR_SERVICE_KEY};
createServer(async(req,res)=>{
 try{const response=await worker.fetch(new Request(`http://localhost:${port}${req.url}`),env);
 res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}
 catch(error){res.writeHead(500);res.end('Preview error');console.error(error)}
}).listen(port,'0.0.0.0',()=>console.log(`Preview listening on ${port}`));
