import {createServer} from 'node:http';
import worker from './dist/server/index.js';
const port=Number(process.env.PORT||4173);
createServer(async(req,res)=>{
 try{const response=await worker.fetch(new Request(`http://localhost:${port}${req.url}`),{});
 res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}
 catch(error){res.writeHead(500);res.end('Preview error');console.error(error)}
}).listen(port,'0.0.0.0',()=>console.log(`Preview listening on ${port}`));
