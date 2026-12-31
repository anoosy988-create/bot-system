const fs=require('fs');
let s=fs.readFileSync('index.js','utf8');
const start = s.indexOf("if (exceeded) {\r\n\r\n                        clearCount(protectionCounts.roles, key);");
const end = s.indexOf("                    }\r\n                }\r\n\r\n                await sendLog(\r\n                    guild,\r\n                    'moderation',\r\n                    '\uFFFD???\uFFFD?? Role Protection',", start);
console.log('start=',start,'end=',end);
