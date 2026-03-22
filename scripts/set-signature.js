const Database = require('better-sqlite3');
const path = require('path');
const DB_PATH = path.join(__dirname, '..', 'data', 'outreach.db');
const db = new Database(DB_PATH);

const signature = `<table cellpadding="0" cellspacing="0" border="0" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a;line-height:1.4">
<tr>
<td style="vertical-align:top;padding-right:14px;border-right:2px solid #1a1a1a">
<div style="width:120px;height:120px;background:#000;display:flex;align-items:center;justify-content:center">
<span style="color:#fff;font-size:32px;font-weight:900;font-family:Arial Black,sans-serif;letter-spacing:3px">LUBU</span>
</div>
</td>
<td style="vertical-align:top;padding-left:14px">
<div style="margin:0 0 2px 0"><strong style="font-size:16px">Luca Buratto</strong> <span style="font-size:14px;color:#555">- CEO</span></div>
<div style="font-size:13px;color:#333;margin:0 0 10px 0">Proactive health monitoring through AI-powered insoles.</div>
<div style="font-size:13px;margin:0 0 3px 0">\u260E <a href="tel:+14243866749" style="color:#1a1a1a;text-decoration:none">+1 424 386 6749</a></div>
<div style="font-size:13px;margin:0 0 3px 0">\u2709 <a href="mailto:luca@lubu.ai" style="color:#1a1a1a;text-decoration:none">luca@lubu.ai</a></div>
<div style="font-size:13px;margin:0 0 8px 0">\uD83C\uDF10 <a href="https://www.lubu.ai" style="color:#1a1a1a;text-decoration:none">www.lubu.ai</a></div>
</td>
</tr>
</table>`;

db.prepare("UPDATE settings SET email_signature = ? WHERE id = 1").run(signature);
const check = db.prepare("SELECT length(email_signature) as len FROM settings WHERE id = 1").get();
console.log("Saved signature, length:", check.len);
db.close();
