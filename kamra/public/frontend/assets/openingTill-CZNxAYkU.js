function s(r){const n=r.filter(e=>!e.open_session);if(n.length===1)return n[0];const t=n.filter(e=>e.kind==="Front Desk");return t.length===1?t[0]:null}export{s};
