const enc = new TextEncoder();
const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" }
});
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
async function sign(value, secret) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), {name:"HMAC",hash:"SHA-256"}, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(value)));
}
async function validSession(request, env) {
  const cookie = request.headers.get("Cookie") || "";
  const token = cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith("sid="))?.slice(4);
  if (!token || !env.SESSION_SECRET) return false;
  const [expires, sig] = token.split(".");
  if (!expires || !sig || Number(expires) < Date.now()) return false;
  return (await sign(expires, env.SESSION_SECRET)) === sig;
}
const cookie = (v, maxAge) => `sid=${v}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
const today = () => new Date().toISOString().slice(0,10);
export async function onRequest({request, env}) {
  if (!env.DB) return json({error:"اتصال دیتابیس تنظیم نشده است."},500);
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/,"");
  if (path === "login" && request.method === "POST") {
    const body = await request.json().catch(()=>({}));
    if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return json({error:"تنظیمات امنیتی سرور کامل نیست."},500);
    if (body.password !== env.ADMIN_PASSWORD) return json({error:"رمز عبور نادرست است."},401);
    // Persistent, browser-specific HttpOnly cookie: 90 days on this device.
    const exp = String(Date.now()+90*24*60*60*1000);
    const token = exp+"."+await sign(exp,env.SESSION_SECRET);
    return new Response(JSON.stringify({ok:true}),{headers:{
      "content-type":"application/json",
      "set-cookie":cookie(token,90*24*60*60),
      "cache-control":"no-store"
    }});
  }
  if (path === "logout" && request.method === "POST")
    return new Response(JSON.stringify({ok:true}),{headers:{"content-type":"application/json","set-cookie":cookie("",0)}});
  if (!(await validSession(request,env))) return json({error:"ابتدا وارد حساب ادمین شوید."},401);

  if (path === "customers" && request.method === "GET") {
    const q = (url.searchParams.get("q") || "").trim();
    const rows = await env.DB.prepare(`
      SELECT c.*,
      (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.customer_id=c.id) AS total_paid,
      (SELECT COUNT(*) FROM payments p WHERE p.customer_id=c.id) AS payment_count
      FROM customers c
      WHERE (?='' OR c.name LIKE ? OR c.phone LIKE ?)
      ORDER BY c.end_date ASC, c.id DESC
    `).bind(q,`%${q}%`,`%${q}%`).all();
    return json({customers:rows.results || []});
  }
  if (path === "customers" && request.method === "POST") {
    const b = await request.json().catch(()=>({}));
    if (!b.name?.trim() || !b.phone?.trim() || !b.start_date || !b.end_date || b.end_date < b.start_date)
      return json({error:"نام، موبایل و تاریخ‌های معتبر الزامی هستند."},400);
    const amount = Math.max(0,Math.floor(Number(b.agreed_amount)||0));
    const r = await env.DB.prepare("INSERT INTO customers(name,phone,start_date,end_date,agreed_amount,notes) VALUES(?,?,?,?,?,?)")
      .bind(b.name.trim(),b.phone.trim(),b.start_date,b.end_date,amount,String(b.notes||"").slice(0,1000)).run();
    return json({ok:true,id:r.meta.last_row_id},201);
  }
  const customerMatch = path.match(/^customers\/(\d+)$/);
  if (customerMatch && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM customers WHERE id=?").bind(Number(customerMatch[1])).run();
    return json({ok:true});
  }
  const renewMatch = path.match(/^customers\/(\d+)\/renew$/);
  if (renewMatch && request.method === "POST") {
    const id=Number(renewMatch[1]), b=await request.json().catch(()=>({}));
    if (!b.start_date || !b.end_date || b.end_date < b.start_date) return json({error:"تاریخ تمدید معتبر نیست."},400);
    const amount=Math.max(0,Math.floor(Number(b.amount)||0));
    const exists=await env.DB.prepare("SELECT id FROM customers WHERE id=?").bind(id).first();
    if (!exists) return json({error:"مشتری پیدا نشد."},404);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO payments(customer_id,amount,paid_at,service_start,service_end,note) VALUES(?,?,?,?,?,?)")
        .bind(id,amount,b.paid_at||today(),b.start_date,b.end_date,String(b.note||"").slice(0,500)),
      env.DB.prepare("UPDATE customers SET start_date=?,end_date=?,agreed_amount=? WHERE id=?")
        .bind(b.start_date,b.end_date,Math.max(0,Math.floor(Number(b.agreed_amount)||amount)),id)
    ]);
    return json({ok:true});
  }
  if (renewMatch && request.method === "GET") {
    const rows=await env.DB.prepare("SELECT * FROM payments WHERE customer_id=? ORDER BY paid_at DESC,id DESC").bind(Number(renewMatch[1])).all();
    return json({payments:rows.results||[]});
  }
  if (path === "stats" && request.method === "GET") {
    const [counts, revenue] = await Promise.all([
      env.DB.prepare(`SELECT
        SUM(CASE WHEN end_date >= ? THEN 1 ELSE 0 END) active,
        SUM(CASE WHEN end_date >= ? AND end_date <= ? THEN 1 ELSE 0 END) expiring,
        SUM(CASE WHEN end_date < ? THEN 1 ELSE 0 END) expired
        FROM customers`).bind(today(),today(),new Date(Date.now()+3*86400000).toISOString().slice(0,10),today()).first(),
      env.DB.prepare("SELECT COALESCE(SUM(amount),0) total FROM payments WHERE substr(paid_at,1,7)=substr(?,1,7)").bind(today()).first()
    ]);
    return json({stats:{active:counts.active||0,expiring:counts.expiring||0,expired:counts.expired||0,revenue:revenue.total||0}});
  }
  return json({error:"مسیر پیدا نشد."},404);
}
