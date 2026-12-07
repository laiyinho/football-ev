import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./dist/',import.meta.url));
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json'};
http.createServer((req,res)=>{const name=new URL(req.url,'http://localhost').pathname;const file=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(root)){res.writeHead(403).end();return;}let content;try{content=fs.readFileSync(file);}catch{res.writeHead(404).end('Not found');return;}res.writeHead(200,{'content-type':types[path.extname(file)]??'text/plain'});res.end(content);}).listen(4173,'127.0.0.1',()=>console.log('Local: http://127.0.0.1:4173'));
