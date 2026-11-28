
const CFG = { api: '/api/' };
const S = { user:null, csrf:'', role:'landlord', view:'home', cache:{} };

const $ = s => document.querySelector(s);
const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = v => (Number(v)||0).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const pad = n => String(n).padStart(2,'0');
const today = () => { const d=new Date(); return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); };
const curPeriod = () => { const d=new Date(); return d.getFullYear()+'-'+pad(d.getMonth()+1); };

function toast(msg, type){
  const t = $('#toast'); t.textContent = msg; t.className = 'toast on ' + (type||'');
  clearTimeout(t._t); t._t = setTimeout(()=>{ t.className='toast '+(type||''); }, 2200);
}

async function api(route, params, method){
  method = method || 'GET';
  let url = CFG.api + '?r=' + encodeURIComponent(route);
  const opt = { method, credentials:'same-origin', headers:{ 'Accept':'application/json' } };
  if (method === 'GET') {
    const q = new URLSearchParams();
    Object.entries(params||{}).forEach(([k,v]) => { if (v !== undefined && v !== null && v !== '') q.append(k,v); });
    if (q.toString()) url += '&' + q.toString();
  } else {
    opt.headers['Content-Type'] = 'application/json';
    opt.headers['X-CSRF-Token'] = S.csrf;
    opt.body = JSON.stringify(params||{});
  }
  const res = await fetch(url, opt);
  let j;
  try { j = await res.json(); } catch(e) { throw new Error('服务返回异常（HTTP ' + res.status + '）'); }
  if (j.code === 2001) { if (S.user) kickLogin(); throw new Error('登录已失效'); }
  if (j.code !== 0) throw new Error(j.msg || '请求失败');
  return j.data;
}
const GET = (r,p) => api(r,p,'GET');
const POST = (r,p) => api(r,p,'POST');

/** 手机端先把图片压到 85% 再上传，省流量也省服务器存储 */
function compressImage(file, maxSide, quality){
  maxSide = maxSide || 1920; quality = quality || 0.85;
  return new Promise(resolve => {
    if (!/^image\//.test(file.type) || file.size < 120 * 1024) return resolve(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => {
        if (!b) return resolve(file);
        resolve(new File([b], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }));
      }, 'image/jpeg', quality);
    };
    img.onerror = () => resolve(file);
    img.src = URL.createObjectURL(file);
  });
}

async function uploadImage(file){
  const f = await compressImage(file);
  const fd = new FormData(); fd.append('file', f);
  const res = await fetch(CFG.api + 'upload.php?r=image', { method:'POST', body:fd, credentials:'same-origin', headers:{'X-CSRF-Token':S.csrf} });
  const txt = await res.text();
  let j;
  try { j = JSON.parse(txt); } catch(e) { throw new Error('上传失败：服务器返回异常（HTTP ' + res.status + '）'); }
  if (j.code === 2001) { kickLogin(); throw new Error('登录已失效，请重新登录'); }
  if (j.code !== 0) throw new Error(j.msg || '上传失败');
  return j.data.url;
}

/* ---------- 弹层 ---------- */
/* ---------- 可搜索下拉：所有 <select> 都能输入筛选 ---------- */
function enhanceSelect(sel){
  if (!sel || sel.dataset.ssDone || sel.classList.contains('ss-hide')) return;
  sel.dataset.ssDone = '1';
  const wrap = document.createElement('div');
  wrap.className = 'ss';
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'ss-inp'; inp.autocomplete = 'off';
  inp.placeholder = '点此选择，可输入搜索';
  const panel = document.createElement('div');
  panel.className = 'ss-panel';
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(inp); wrap.appendChild(panel); wrap.appendChild(sel);
  sel.classList.add('ss-hide');
  const curText = () => { const o = sel.options[sel.selectedIndex]; return o ? o.textContent : ''; };
  inp.value = curText();
  let items = [];
  function paint(kw){
    const all = Array.from(sel.options);
    items = kw ? all.filter(o => (o.textContent||'').toLowerCase().indexOf(kw.toLowerCase()) > -1) : all;
    panel.innerHTML = items.length
      ? items.map((o,i) => '<div class="ss-opt' + (o.value===sel.value?' act':'') + '" data-i="' + i + '">' + esc(o.textContent) + '</div>').join('')
      : '<div class="ss-none">无匹配项</div>';
  }
  function close(){ panel.classList.remove('on'); inp.value = curText(); }
  function pick(o){
    if (!o) return;
    sel.value = o.value; inp.value = o.textContent; panel.classList.remove('on');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  inp.addEventListener('focus', () => { paint(inp.value !== curText() ? inp.value : ''); panel.classList.add('on'); });
  inp.addEventListener('input', () => { paint(inp.value); panel.classList.add('on'); });
  inp.addEventListener('blur', () => setTimeout(close, 150));
  panel.addEventListener('mousedown', e => { const d = e.target.closest('.ss-opt'); if (!d) return; e.preventDefault(); pick(items[Number(d.dataset.i)]); });
  sel.addEventListener('change', () => { if (document.activeElement !== inp) inp.value = curText(); });
}
function enhanceSelects(root){
  const scope = root && root.querySelectorAll ? root : document;
  if (scope.tagName === 'SELECT') enhanceSelect(scope);
  scope.querySelectorAll && scope.querySelectorAll('select').forEach(enhanceSelect);
}
new MutationObserver(muts => { for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) enhanceSelects(n); })
  .observe(document.body, { childList: true, subtree: true });

/* 验证码按钮倒计时 */
function bindCodeBtn(btn, sendFn){
  let left = 0;
  btn.addEventListener('click', async () => {
    if (left > 0 || btn.disabled) return;
    btn.disabled = true; btn.textContent = '发送中…';
    try {
      const d = await sendFn();
      toast('验证码已发送' + (d && d.email ? '至 ' + d.email : ''), 'ok');
      left = 60; btn.textContent = left + 's';
      const t = setInterval(() => { left--; if (left <= 0) { clearInterval(t); btn.disabled = false; btn.textContent = '重新获取'; } else btn.textContent = left + 's'; }, 1000);
    } catch(e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = '获取验证码'; }
  });
}

function openSheet(html){
  $('#sheet').innerHTML = html;
  $('#mask').classList.add('on');
  setTimeout(() => enhanceSelects($('#sheet')), 0);
}
function closeSheet(){ $('#mask').classList.remove('on'); $('#sheet').innerHTML=''; }
$('#mask').addEventListener('click', e => { if (e.target.id === 'mask') closeSheet(); });

/* ---------- 登录 ---------- */
function kickLogin(){
  S.user = null; S.csrf = '';
  $('#app').style.display='none'; $('#login').style.display='block';
  toast('登录已失效，请重新登录','err');
}
async function doLogin(){
  const u = $('#lu').value.trim(), p = $('#lp').value;
  if (!u || !p) { $('#le').textContent = '请输入登录名和口令'; return; }
  const btn = $('#lbtn'); btn.disabled = true; btn.textContent = '登录中…';
  $('#le').textContent = '';
  try {
    const d = await POST('auth.login', { username:u, password:p });
    S.user = d.user; S.csrf = d.csrf; S.role = d.user.role;
    startApp();
  } catch(e) { $('#le').textContent = e.message; }
  finally { btn.disabled = false; btn.textContent = '登 录'; }
}
$('#lbtn').onclick = doLogin;
$('#lu').onkeydown = e => { if (e.key==='Enter') $('#lp').focus(); };
$('#lp').onkeydown = e => { if (e.key==='Enter') doLogin(); };
$('#lforgot').onclick = e => { e.preventDefault(); forgotSheet(); };
$('#lreg').onclick = e => { e.preventDefault(); registerSheet(); };

/* 登录页：租客自助注册（手机号即登录名） */
function registerSheet(){
  openSheet('<h3>租客注册</h3>'
    + '<div class="hint">用手机号注册，注册后可直接登录查看账单、报修。已在房东处登记过的手机号会自动关联原有档案。</div>'
    + '<div class="sh-row"><label>姓名</label><input id="rN" placeholder="真实姓名，2-16 字"></div>'
    + '<div class="sh-row"><label>手机号</label><input id="rT" inputmode="numeric" maxlength="11" placeholder="11 位手机号（也是登录名）"></div>'
    + '<div class="sh-row"><label>口令</label><input id="rP" type="password" placeholder="8-20 位，含大小写/数字/符号至少三类"></div>'
    + '<div class="sh-row"><label>邮箱</label><input id="rE" placeholder="选填，用于忘记口令时收验证码"></div>'
    + '<button class="btn" id="rok" style="margin-top:12px">注册并登录</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  $('#rok').onclick = async () => {
    const name = $('#rN').value.trim(), phone = $('#rT').value.trim(), pwd = $('#rP').value, email = $('#rE').value.trim();
    if (!name || !phone || !pwd) return toast('请填写姓名、手机号和口令','err');
    if (!/^1[3-9]\d{9}$/.test(phone)) return toast('手机号格式不正确','err');
    const btn = $('#rok'); btn.disabled = true; btn.textContent = '注册中…';
    try {
      const d = await POST('auth.register', { name, phone, password: pwd, email });
      S.user = d.user; S.csrf = d.csrf; S.role = d.user.role;
      closeSheet(); startApp();
      toast('注册成功，已为你登录','ok');
    } catch(e) { toast(e.message,'err'); }
    finally { btn.disabled = false; btn.textContent = '注册并登录'; }
  };
}

/* 登录页：邮箱验证码重置口令 */
function forgotSheet(){
  openSheet('<h3>重置口令</h3>'
    + '<div class="hint">验证码发到账号已绑定的邮箱；未绑定请联系房东/管理员。</div>'
    + '<div class="sh-row"><label>登录名</label><input id="fU" value="' + esc($('#lu').value.trim()) + '" placeholder="账号"></div>'
    + '<div class="sh-row"><label>邮箱验证码</label>'
    + '<div style="display:flex;gap:8px"><input id="fC" inputmode="numeric" placeholder="6 位数字" style="flex:1"><button class="btn ghost" id="fS" style="white-space:nowrap;width:auto;padding:0 12px">获取</button></div></div>'
    + '<div class="sh-row"><label>新口令</label><input id="fP" type="password" placeholder="8-20 位，至少三类字符"></div>'
    + '<button class="btn" id="fok" style="margin-top:12px">重置口令</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  bindCodeBtn($('#fS'), () => POST('auth.reset_send', { username: $('#fU').value.trim() }));
  $('#fok').onclick = async () => {
    const username = $('#fU').value.trim(), code = $('#fC').value.trim(), np = $('#fP').value;
    if (!username || !code || !np) return toast('请填写完整','err');
    try {
      await POST('auth.reset_apply', { username, code, new_password: np });
      toast('口令已重置，请用新口令登录','ok');
      $('#lu').value = username; $('#lp').value = '';
      closeSheet(); $('#lp').focus();
    } catch(e) { toast(e.message,'err'); }
  };
}

/* ---------- 导航 ---------- */
const TABS = {
  landlord: [['home','首页','🏠'],['houses','房源','🏢'],['bills','账单','💰'],['repairs','报修','🔧'],['mine','我的','👤']],
  tenant:   [['home','我的房屋','🏠'],['bills','账单','💰'],['repairs','报修','🔧'],['notices','公告','📢'],['mine','我的','👤']],
};
const TITLES = { home:'首页', houses:'房源', bills:'账单', repairs:'报修', notices:'公告', mine:'我的' };
const SUBS = {
  landlord: { home:'经营概览', houses:'房间与合同', bills:'应收与实收', repairs:'工单处理', mine:'账号与设置' },
  tenant: { home:'我的租住信息', bills:'我的账单', repairs:'在线报修', notices:'通知公告', mine:'账号与设置' },
};
function renderTabbar(){
  const list = TABS[S.role === 'tenant' ? 'tenant' : 'landlord'];
  $('#tabbar').innerHTML = list.map(([k,t,i]) =>
    '<button data-v="' + k + '" class="' + (S.view===k?'on':'') + '"><i>' + i + '</i>' + t + '</button>').join('');
  Array.from($('#tabbar').children).forEach(b => b.onclick = () => go(b.dataset.v));
}
function go(view){
  S.view = view;
  $('#hTitle').textContent = TITLES[view] || view;
  $('#hSub').textContent = (SUBS[S.role==='tenant'?'tenant':'landlord'] || {})[view] || '';
  $('#hAct').hidden = true;
  Array.from($('#tabbar').children).forEach(b => b.classList.toggle('on', b.dataset.v === view));
  const fn = RENDER[view];
  if (fn) fn();
  window.scrollTo(0,0);
}
function startApp(){
  $('#login').style.display = 'none';
  $('#app').style.display = 'block';
  renderTabbar();
  go('home');
}

/* =========================================================
   房东端
   ========================================================= */
const RENDER = {};

RENDER.home = async () => {
  if (S.role === 'tenant') return tenantHome();
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('dashboard.summary');
    S.cache.dash = d;
    const max = Math.max.apply(null, d.trend.map(x => Number(x.amount))) || 1;
    $('#page').innerHTML =
      '<div class="kpis">'
      + '<div class="kpi"><div class="v">' + d.room.total + '<small>间</small></div><div class="k">房间总数</div></div>'
      + '<div class="kpi"><div class="v">' + d.occupancy + '<small>%</small></div><div class="k">出租率</div></div>'
      + '<div class="kpi red"><div class="v">' + money(d.month.unpaid) + '</div><div class="k">本月未收</div></div>'
      + '</div>'
      + '<div class="card"><div class="top"><b>本月收支</b><span class="pill g">' + d.month.period + '</span></div>'
        + '<div class="meta">应收 <b class="money">¥' + money(d.month.amount) + '</b>　已收 <b class="money">¥' + money(d.month.paid) + '</b>　共 ' + d.month.count + ' 笔</div>'
        + '<div class="rowbtns"><button class="btn sm ghost" data-act="gen">生成本月账单</button><button class="btn sm ghost" data-act="go" data-v="bills">去收款</button></div></div>'
      + '<div class="sect">待办</div>'
      + '<div class="kpis" style="grid-template-columns:1fr 1fr">'
        + '<div class="kpi amber"><div class="v">' + d.repair_pending + '<small>单</small></div><div class="k">待处理报修</div></div>'
        + '<div class="kpi red"><div class="v">' + d.expiring_30d + '<small>份</small></div><div class="k">30 天内到期</div></div>'
      + '</div>'
      + '<div class="sect">近 6 个月实收</div>'
      + '<div class="card"><div style="display:flex;align-items:flex-end;gap:6px;height:110px">'
        + d.trend.map(t => {
            const h = Math.max(3, Math.round(Number(t.amount)/max*100));
            return '<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%">'
              + '<div style="width:100%;max-width:26px;height:' + h + '%;background:linear-gradient(180deg,#2aa88c,#0f6b58);border-radius:5px 5px 0 0"></div>'
              + '<div style="font-size:10px;color:#93a29e;margin-top:4px">' + t.month.slice(5) + '月</div></div>';
          }).join('')
        + '</div></div>'
      + '<div class="sect">最近账单</div>'
      + (d.recent_bills.length ? d.recent_bills.map(b =>
          '<div class="card"><div class="top"><b>' + esc(b.building_name) + ' ' + esc(b.room_code) + '</b>'
          + billPill(b.status) + '</div><div class="meta">' + esc(b.period) + ' · 应收 <span class="money">¥' + money(b.amount) + '</span></div></div>').join('')
        : '<div class="empty">暂无账单</div>')
      ;
    bindActs();
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};

function billPill(s){
  return {0:'<span class="pill a">未收</span>',1:'<span class="pill g">已收</span>',2:'<span class="pill r">逾期</span>',3:'<span class="pill n">已减免</span>'}[s] || '';
}
function repairPill(s){
  return {0:'<span class="pill r">待处理</span>',1:'<span class="pill a">处理中</span>',2:'<span class="pill g">已完成</span>',3:'<span class="pill n">已关闭</span>'}[s] || '';
}

function bindActs(){
  document.querySelectorAll('[data-act]').forEach(el => {
    el.onclick = () => {
      const a = el.dataset.act;
      if (a === 'go') go(el.dataset.v);
      if (a === 'gen') genBills();
    };
  });
}

async function genBills(){
  if (!confirm('为「' + curPeriod() + '」所有在租合同生成租金账单？已存在的会自动跳过。')) return;
  try { const r = await POST('bill.generate', {period:curPeriod()}); toast('生成 ' + r.created + ' 笔，跳过 ' + r.skipped + ' 笔','ok'); RENDER.home(); }
  catch(e) { toast(e.message,'err'); }
}

/* ---------- 房源 ---------- */
RENDER.houses = async () => {
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  S.cache.houseKw = S.cache.houseKw || '';
  try {
    const kw = S.cache.houseKw;
    const [bs, rooms] = await Promise.all([GET('house.buildings'), GET('house.rooms', {size:100, keyword:kw})]);
    const st = s => s===2 ? '<span class="pill g">已出租</span>' : (s===3 ? '<span class="pill a">维修中</span>' : '<span class="pill n">空置</span>');
    $('#page').innerHTML = '<div style="display:flex;gap:8px;margin-bottom:10px">'
      + '<input id="hkw" placeholder="搜楼栋 / 房号 / 租客" value="' + esc(kw) + '" style="flex:1;border:1px solid var(--line);border-radius:10px;padding:10px;background:#fff;font-size:13.5px">'
      + '<button class="btn sm" id="hsearch" style="white-space:nowrap">搜索</button></div>'
      + '<div class="filter">' + bs.list.map(b => '<button>' + esc(b.name) + ' ' + b.rented_count + '/' + b.room_count + '</button>').join('') + '</div>'
      + (rooms.list.length ? rooms.list.map(r => '<div class="card" data-room="' + r.id + '">'
          + '<div class="top"><b>' + esc(r.building_name) + ' ' + esc(r.code) + '</b>' + st(r.status) + '</div>'
          + '<div class="meta">' + esc(r.layout||'—') + ' · ' + esc(r.area) + '㎡ · 月租 <span class="money">¥' + money(r.rent) + '</span></div>'
          + '<div class="meta">' + (r.tenant_name
              ? '租客 ' + esc(r.tenant_names || r.tenant_name) + (Number(r.tenant_count) > 1 ? '（' + r.tenant_count + ' 人）' : '（' + esc(r.tenant_phone) + '）') + ' · 到期 ' + esc(r.end_date)
              : '当前空置') + '</div>'
          + '</div>').join('') : '<div class="empty">' + (kw ? '没有匹配「' + esc(kw) + '」的房间' : '还没有房源') + '</div>');
    document.querySelectorAll('[data-room]').forEach(el => el.onclick = () => roomSheet(Number(el.dataset.room)));
    const doSearch = () => { S.cache.houseKw = $('#hkw').value.trim(); RENDER.houses(); };
    $('#hsearch').onclick = doSearch;
    $('#hkw').onkeydown = e => { if (e.key === 'Enter') doSearch(); };
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};

async function roomSheet(id){
  const d = await GET('house.roomDetail', {id});
  const r = d.room, c = d.contract;
  const cs = d.contracts || (c ? [c] : []);
  const active = cs.filter(x => Number(x.status) === 1 || Number(x.status) === 4);
  const bills = (d.bills||[]).map(b => '<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px dashed #eef2f1;font-size:12.5px">'
    + '<span>' + esc(b.period) + ' · ' + ['','租金','水费','电费','物业费','其他'][b.type] + '</span>'
    + '<span><span class="money">¥' + money(b.amount) + '</span> ' + billPill(b.status) + '</span></div>').join('') || '<div class="hint">暂无账单</div>';
  const cbox = active.length ? active.map(x => '<div style="padding:7px 0;border-bottom:1px dashed #eef2f1">'
      + '<div style="font-size:13px"><b>' + esc(x.tenant_name) + '</b> ' + esc(x.tenant_phone||'') + '</div>'
      + '<div class="hint" style="margin:2px 0 0">' + esc(x.start_date) + ' ~ ' + esc(x.end_date) + ' · 合同 ' + esc(x.contract_no) + '</div></div>').join('')
    : '<div class="hint">空置</div>';
  const furn = (function(){ try { const a = JSON.parse(r.furniture || '[]'); return Array.isArray(a) ? a : []; } catch(e) { return []; } })();
  openSheet('<h3>' + esc(r.building_name) + ' ' + esc(r.code) + '</h3>'
    + '<dl class="kv"><dt>户型 / 面积</dt><dd>' + esc(r.layout) + ' / ' + esc(r.area) + '㎡</dd>'
    + '<dt>月租 / 押金</dt><dd class="money">¥' + money(r.rent) + ' / ¥' + money(r.deposit) + '</dd>'
    + '<dt>水电单价</dt><dd>' + r.water_price + ' 元/吨 · ' + r.elec_price + ' 元/度</dd>'
    + (furn.length ? '<dt>家具 / 设施</dt><dd>' + furn.map(n => '<span class="pill b" style="margin:0 4px 4px 0">' + esc(n) + '</span>').join('') + '</dd>' : '') + '</dl>'
    + '<div class="sect">在租租客（' + active.length + '）</div>' + cbox
    + '<div class="sect">近期账单</div>' + bills
    + '<button class="btn ghost" style="margin-top:14px" data-close>关闭</button>');
  $('[data-close]').onclick = closeSheet;
}

/* ---------- 账单 ---------- */
RENDER.bills = async () => {
  if (S.role === 'tenant') return tenantBills();
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  S.cache.billPeriod = S.cache.billPeriod || curPeriod();
  S.cache.billKw = S.cache.billKw || '';
  try {
    const d = await GET('bill.list', {period:S.cache.billPeriod, size:50, keyword:S.cache.billKw});
    const totalUnpaid = d.list.filter(b => b.status !== 1 && b.status !== 3).reduce((s,b) => s + (Number(b.amount)-Number(b.paid_amount)), 0);
    $('#page').innerHTML = '<div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">'
      + '<input type="month" id="pSel" value="' + S.cache.billPeriod + '" style="flex:1;border:1px solid var(--line);border-radius:10px;padding:9px;background:#fff">'
      + '</div>'
      + '<div style="display:flex;gap:8px;margin-bottom:10px">'
      + '<input id="bkw" placeholder="搜房号 / 楼栋 / 租客 / 账单号" value="' + esc(S.cache.billKw) + '" style="flex:1;border:1px solid var(--line);border-radius:10px;padding:10px;background:#fff;font-size:13.5px">'
      + '<button class="btn sm" id="bsearch">搜索</button></div>'
      + '<div class="kpis" style="grid-template-columns:1fr 1fr"><div class="kpi"><div class="v">' + d.total + '<small>笔</small></div><div class="k">本期账单</div></div>'
      + '<div class="kpi red"><div class="v">' + money(totalUnpaid) + '</div><div class="k">本期未收</div></div></div>'
      + (d.list.length ? d.list.map(b => '<div class="card">'
          + '<div class="top"><b>' + esc(b.building_name) + ' ' + esc(b.room_code) + '</b>' + billPill(b.status) + '</div>'
          + '<div class="meta">' + esc(b.tenant_name||'—') + ' · ' + ['','租金','水费','电费','物业费','其他'][b.type] + ' · 应收日 ' + esc(b.due_date) + '</div>'
          + '<div class="meta">应收 <span class="money">¥' + money(b.amount) + '</span>　已收 <span class="money">¥' + money(b.paid_amount) + '</span></div>'
          + (b.status !== 1 && b.status !== 3 ? '<div class="rowbtns"><button class="btn sm" data-pay="' + b.id + '" data-left="' + (Number(b.amount)-Number(b.paid_amount)).toFixed(2) + '">登记收款</button>'
              + '<button class="btn sm ghost" data-disc="' + b.id + '">减免</button></div>' : '')
          + (Number(b.paid_amount) > 0 ? '<div class="rowbtns"><button class="btn sm ghost" data-rev="' + b.id + '" data-no="' + esc(b.bill_no) + '">撤销收款</button></div>' : '')
          + '</div>').join('') : '<div class="empty">本期没有账单</div>');
    $('#pSel').onchange = e => { S.cache.billPeriod = e.target.value; RENDER.bills(); };
    const doBS = () => { S.cache.billKw = $('#bkw').value.trim(); RENDER.bills(); };
    $('#bsearch').onclick = doBS;
    $('#bkw').onkeydown = e => { if (e.key === 'Enter') doBS(); };
    document.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => paySheet(b.dataset.pay, Number(b.dataset.left)));
    document.querySelectorAll('[data-rev]').forEach(b => b.onclick = () => revokePay(b.dataset.rev, b.dataset.no));
    document.querySelectorAll('[data-disc]').forEach(b => b.onclick = () => discSheet(b.dataset.disc));
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};

function qrHTML(ch, amount){
  if (!ch || !ch.enabled) return '';
  return '<div style="text-align:center;border:1px dashed var(--line);border-radius:10px;padding:10px;margin-top:10px;background:#fff">'
    + '<div class="hint" style="margin:0 0 6px">' + esc(ch.name) + '收款码 · 应付 ¥' + money(amount) + '</div>'
    + '<img src="' + esc(ch.qr) + '" style="width:170px;max-height:170px;object-fit:contain;border-radius:8px">'
    + '<div class="hint" style="margin:6px 0 0">长按图片可保存 / 识别，付款后按下方按钮确认</div></div>';
}
async function revokePay(id, no){
  if (!confirm('撤销账单 ' + (no||'') + ' 的收款？账单会回到未收状态。')) return;
  try { await POST('bill.revoke', {id:Number(id)}); toast('已撤销收款','ok'); RENDER.bills(); }
  catch(e) { toast(e.message,'err'); }
}
async function paySheet(id, left){
  let ch = null;
  try { ch = await GET('pay.channels'); } catch(e) { ch = null; }
  openSheet('<h3>收款</h3>'
    + '<div class="hint">应收欠款 <b>¥' + money(left) + '</b>。租客扫码付款后，点「确认收款」登记到账；也可直接手工登记。</div>'
    + (ch ? qrHTML(ch.wx, left) + qrHTML(ch.alipay, left) : '')
    + '<div class="sh-row" style="margin-top:10px"><label>本次收款金额（元）</label><input id="pa" type="number" step="0.01" value="' + left + '"></div>'
    + '<div class="sh-row"><label>收款方式</label><select id="pm"><option value="1">微信</option><option value="2">支付宝</option><option value="3">银行转账</option><option value="4">现金</option></select></div>'
    + '<div class="sh-row"><label>备注</label><input id="pr" placeholder="选填"></div>'
    + '<button class="btn" id="pok">确认收款</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  $('#pok').onclick = async () => {
    const amount = Number($('#pa').value);
    if (!(amount > 0)) return toast('请输入收款金额','err');
    try { await POST('bill.pay', {id:Number(id), amount, method:Number($('#pm').value), remark:$('#pr').value.trim()}); toast('收款已登记','ok'); closeSheet(); RENDER.bills(); }
    catch(e) { toast(e.message,'err'); }
  };
}
function discSheet(id){
  openSheet('<h3>账单减免</h3>'
    + '<div class="sh-row"><label>减免后应收金额</label><input id="da" type="number" step="0.01" placeholder="如 2600"></div>'
    + '<div class="hint">减免会写入审计日志，便于事后核对。</div>'
    + '<button class="btn" id="dok" style="margin-top:12px">确认减免</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  $('#dok').onclick = async () => {
    try { await POST('bill.discount', {id:Number(id), amount:Number($('#da').value)}); toast('已更新','ok'); closeSheet(); RENDER.bills(); }
    catch(e) { toast(e.message,'err'); }
  };
}

/* ---------- 报修 ---------- */
RENDER.repairs = async () => {
  if (S.role === 'tenant') return tenantRepairs();
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('repair.list', {size:50});
    $('#page').innerHTML = (d.list.length ? d.list.map(r => '<div class="card">'
      + '<div class="top"><b>#' + r.id + ' ' + esc(r.building_name) + ' ' + esc(r.room_code) + ' · ' + esc(r.type) + '</b>' + repairPill(r.status) + '</div>'
      + '<div class="meta">' + esc(r.content) + '</div>'
      + '<div class="meta">' + esc(r.created_at) + '　处理人：' + esc(r.handler||'—') + '</div>'
      + (r.status !== 2 && r.status !== 3 ? '<div class="rowbtns"><button class="btn sm" data-adv="' + r.id + '" data-st="' + (r.status+1) + '">设为' + (r.status===0?'处理中':'已完成') + '</button>'
          + '<button class="btn sm ghost" data-dtl="' + r.id + '">详情</button></div>' : '<div class="rowbtns"><button class="btn sm ghost" data-dtl="' + r.id + '">详情</button></div>')
      + '</div>').join('') : '<div class="empty">暂无报修工单</div>');
    document.querySelectorAll('[data-adv]').forEach(b => b.onclick = async () => {
      try { await POST('repair.update', {id:Number(b.dataset.adv), status:Number(b.dataset.st)}); toast('状态已更新','ok'); RENDER.repairs(); }
      catch(e) { toast(e.message,'err'); }
    });
    document.querySelectorAll('[data-dtl]').forEach(b => b.onclick = () => repairDetail(b.dataset.dtl));
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
async function repairDetail(id){
  const d = await GET('repair.detail', {id});
  const p = d.repair;
  const imgs = (p.images||[]).map(u => '<img src="' + esc(u) + '" style="width:96px;height:96px;object-fit:cover;border-radius:8px;margin-right:6px">').join('');
  openSheet('<h3>工单 #' + p.id + '</h3><dl class="kv">'
    + '<dt>房间</dt><dd>' + esc(p.building_name) + ' ' + esc(p.room_code) + '</dd>'
    + '<dt>类型</dt><dd>' + esc(p.type) + ' / 优先级' + ['','低','中','高'][p.priority] + '</dd>'
    + '<dt>描述</dt><dd>' + esc(p.content) + '</dd>'
    + '<dt>状态</dt><dd>' + ['待处理','处理中','已完成','已关闭'][p.status] + '</dd>'
    + '<dt>处理人</dt><dd>' + esc(p.handler||'—') + '</dd>'
    + '<dt>提交时间</dt><dd>' + esc(p.created_at) + '</dd>'
    + '<dt>处理说明</dt><dd>' + esc(p.feedback||'—') + '</dd></dl>'
    + (imgs ? '<div class="sect">现场照片</div><div>' + imgs + '</div>' : '')
    + '<button class="btn ghost" style="margin-top:14px" data-close>关闭</button>');
  $('[data-close]').onclick = closeSheet;
}

/* ---------- 公告 ---------- */
RENDER.notices = async () => {
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('notice.list', {size:20});
    $('#page').innerHTML = d.list.length ? d.list.map(n => '<div class="card">'
      + '<div class="top"><b>' + esc(n.title) + '</b>' + (n.status===1?'<span class="pill g">已发布</span>':'<span class="pill n">草稿</span>') + '</div>'
      + '<div class="meta">' + esc(n.publish_at || n.created_at) + '</div>'
      + '<div class="note" style="box-shadow:none;padding:10px 0 0;font-size:13px">' + esc(n.content||'') + '</div></div>').join('')
      : '<div class="empty">暂无公告</div>';
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};

/* ---------- 我的 ---------- */
RENDER.mine = async () => {
  const u = S.user || {};
  $('#page').innerHTML = '<div class="card"><dl class="kv">'
    + '<dt>登录名</dt><dd>' + esc(u.username) + '</dd>'
    + '<dt>姓名</dt><dd>' + esc(u.real_name||'—') + '</dd>'
    + '<dt>角色</dt><dd>' + esc({admin:'超级管理员',landlord:'房东/员工',tenant:'租客'}[u.role]||'') + '</dd>'
    + '<dt>手机号</dt><dd>' + esc(u.phone||'—') + '</dd>'
    + '<dt>绑定邮箱</dt><dd>' + esc(u.email||'未绑定') + '</dd></dl></div>'
    + (u.need_pwd_rotate ? '<div class="card" style="color:#a85d00;font-size:12.5px">口令已超过 90 天未更换，请及时修改。</div>' : '')
    + '<button class="btn ghost" id="btnPwd" style="margin-bottom:10px">邮箱验证码改密</button>'
    + '<button class="btn ghost" id="btnBind" style="margin-bottom:10px">绑定 / 换绑邮箱</button>'
    + '<button class="btn red" id="btnOut">退出登录</button>'
    + '<div class="hint" style="text-align:center;margin-top:18px">' + (S.role==='tenant'?'租客自助端':'管理端') + ' · 会话 30 分钟无操作自动退出</div>';
  $('#btnPwd').onclick = pwdSheet;
  $('#btnBind').onclick = () => bindMailSheet();
  $('#btnOut').onclick = async () => {
    try { await POST('auth.logout', {}); } catch(e) {}
    kickLogin();
  };
};
function pwdSheet(){
  const u = S.user || {};
  if (!u.email) { bindMailSheet(true); return; }
  openSheet('<h3>修改口令</h3>'
    + '<div class="hint">验证码将发送到 ' + esc(u.email) + '</div>'
    + '<div class="sh-row"><label>邮箱验证码</label>'
    + '<div style="display:flex;gap:8px"><input id="code" inputmode="numeric" placeholder="6 位数字" style="flex:1"><button class="btn ghost" id="send" style="white-space:nowrap;width:auto;padding:0 12px">获取</button></div></div>'
    + '<div class="sh-row"><label>新口令</label><input id="np" type="password" placeholder="8-20 位，至少三类字符"></div>'
    + '<button class="btn" id="pok" style="margin-top:12px">确认修改</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>'
    + '<div class="hint" style="margin-top:10px"><a href="#" id="oldWay" style="color:#0d7a5f">改用原口令修改</a></div>');
  $('[data-close]').onclick = closeSheet;
  bindCodeBtn($('#send'), () => POST('auth.code_send', {}));
  $('#oldWay').onclick = e => { e.preventDefault(); pwdSheetOld(); };
  $('#pok').onclick = async () => {
    const code = $('#code').value.trim(), np = $('#np').value;
    if (!code || !np) return toast('请填写验证码和新口令','err');
    try {
      await POST('auth.code_change_pwd', { code, new_password: np });
      toast('口令已修改，请重新登录','ok'); closeSheet(); setTimeout(kickLogin, 400);
    } catch(e) { toast(e.message,'err'); }
  };
}
function pwdSheetOld(){
  openSheet('<h3>修改口令</h3>'
    + '<div class="sh-row"><label>原口令</label><input id="op" type="password"></div>'
    + '<div class="sh-row"><label>新口令</label><input id="np" type="password" placeholder="8-20 位，至少三类字符"></div>'
    + '<div class="hint">修改成功后其它终端会立即退出。</div>'
    + '<button class="btn" id="pok" style="margin-top:12px">确认修改</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  $('#pok').onclick = async () => {
    try { const r = await POST('auth.change_pwd', {old_password:$('#op').value, new_password:$('#np').value}); S.csrf = r.csrf; toast('口令已修改','ok'); closeSheet(); }
    catch(e) { toast(e.message,'err'); }
  };
}
function bindMailSheet(force){
  openSheet('<h3>绑定邮箱</h3>'
    + '<div class="sh-row"><label>邮箱地址</label>'
    + '<div style="display:flex;gap:8px"><input id="mail" type="email" placeholder="you@example.com" style="flex:1"><button class="btn ghost" id="send" style="white-space:nowrap;width:auto;padding:0 12px">发送</button></div></div>'
    + '<div class="sh-row"><label>验证码</label><input id="code" inputmode="numeric" placeholder="6 位数字"></div>'
    + (force ? '<div class="hint" style="color:#b4543a">改密前需要先绑定邮箱。</div>' : '')
    + '<button class="btn" id="bok" style="margin-top:12px">确认绑定</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  bindCodeBtn($('#send'), () => POST('auth.bind_send', { email: $('#mail').value.trim() }));
  $('#bok').onclick = async () => {
    const email = $('#mail').value.trim(), code = $('#code').value.trim();
    if (!email || !code) return toast('请填写邮箱和验证码','err');
    try { const d = await POST('auth.bind_apply', { email, code }); S.user.email = d.email; toast('邮箱已绑定：' + d.email,'ok'); closeSheet(); RENDER.mine(); }
    catch(e) { toast(e.message,'err'); }
  };
}

/* =========================================================
   租客端
   ========================================================= */
async function tenantHome(){
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('mine.home');
    if (!d.bound) {
      $('#page').innerHTML = '<div class="empty">账号未绑定租客档案，请联系房东处理</div>';
      return;
    }
    const c = d.contract;
    const cs = (d.contracts && d.contracts.length) ? d.contracts : (c ? [c] : []);
    S.cache.tHome = d;
    const cards = cs.length ? cs.map(x =>
      '<div class="card"><div class="top"><b>' + esc(x.building_name) + ' ' + esc(x.room_code) + '</b>'
      + (x.status===1?'<span class="pill g">生效中</span>':'<span class="pill b">待生效</span>') + '</div>'
      + '<div class="meta">' + esc(x.layout||'') + ' · ' + esc(x.area) + '㎡</div>'
      + '<div class="meta">' + esc(x.start_date) + ' ~ ' + esc(x.end_date) + '</div>'
      + '<div class="meta">月租 <span class="money">¥' + money(x.rent) + '</span>　押金 <span class="money">¥' + money(x.deposit) + '</span></div></div>').join('')
      : '<div class="card"><div class="top"><b>暂无在租房间</b></div><div class="meta">请联系房东签订合同</div></div>';
    $('#page').innerHTML = cards
      + '<div class="kpis" style="grid-template-columns:1fr 1fr">'
        + '<div class="kpi red"><div class="v">' + money(d.unpaid.amount) + '</div><div class="k">待缴金额</div></div>'
        + '<div class="kpi"><div class="v">' + d.unpaid.count + '<small>笔</small></div><div class="k">待缴账单</div></div>'
      + '</div>'
      + '<div class="rowbtns"><button class="btn" id="toBills">查看账单</button><button class="btn ghost" id="toRepair">我要报修</button></div>'
      + '<div class="sect">最新公告</div>'
      + '<div id="noticeBox" class="card"><div class="hint">加载中…</div></div>';
    $('#toBills').onclick = () => go('bills');
    $('#toRepair').onclick = () => go('repairs');
    const nd = await GET('notice.list', {size:3});
    $('#noticeBox').innerHTML = nd.list.length ? nd.list.map(n =>
      '<div style="padding:6px 0"><b style="font-size:13.5px">' + esc(n.title) + '</b><div class="meta">' + esc((n.content||'').slice(0,60)) + '…</div></div>').join('')
      : '<div class="hint">暂无公告</div>';
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
}

async function tenantBills(){
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('mine.bills', {size:50});
    const sum = d.list.filter(b => b.status !== 1 && b.status !== 3).reduce((s,b) => s + Number(b.amount) - Number(b.paid_amount), 0);
    $('#page').innerHTML = '<div class="kpis" style="grid-template-columns:1fr 1fr">'
      + '<div class="kpi red"><div class="v">' + money(sum) + '</div><div class="k">待缴合计</div></div>'
      + '<div class="kpi"><div class="v">' + d.total + '<small>笔</small></div><div class="k">账单数</div></div></div>'
      + '<input id="tkw" class="ss-inp" placeholder="搜账期 / 账单号 / 项目" style="margin-bottom:10px">'
      + (d.list.length ? d.list.map(b => '<div class="card" data-bcard>'
          + '<div class="top"><b>' + esc(b.period) + ' · ' + ['','租金','水费','电费','物业费','其他'][b.type] + '</b>' + billPill(b.status) + '</div>'
          + '<div class="meta">应收 <span class="money">¥' + money(b.amount) + '</span>　已缴 <span class="money">¥' + money(b.paid_amount) + '</span>　应收日 ' + esc(b.due_date) + '</div>'
          + '<div class="meta">账单号 ' + esc(b.bill_no) + '</div>'
          + (b.status !== 1 && b.status !== 3 ? '<div class="rowbtns"><button class="btn sm" data-dec="' + b.id + '" data-amt="' + (Number(b.amount)-Number(b.paid_amount)).toFixed(2) + '" data-no="' + esc(b.bill_no) + '">缴费 / 上传凭证</button></div>' : '')
          + '</div>').join('') : '<div class="empty">暂无账单</div>');
    $('#tkw').oninput = e => {
      const kw = e.target.value.trim().toLowerCase();
      document.querySelectorAll('[data-bcard]').forEach(c => {
        c.style.display = (!kw || c.textContent.toLowerCase().indexOf(kw) >= 0) ? '' : 'none';
      });
    };
    document.querySelectorAll('[data-dec]').forEach(b => b.onclick = () => declareSheet(b.dataset.dec, Number(b.dataset.amt), b.dataset.no));
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
}
async function declareSheet(id, amount, no){
  let ch = null;
  try { ch = await GET('pay.channels'); } catch(e) { ch = null; }
  openSheet('<h3>缴费</h3>'
    + '<div class="hint">账单 ' + esc(no) + '，应缴 <b>¥' + money(amount) + '</b>。' + (ch ? '可扫下方收款码支付，' : '') + '付完上传凭证，房东确认后销账。</div>'
    + (ch ? qrHTML(ch.wx, amount) + qrHTML(ch.alipay, amount) + '<div class="hint" style="margin-top:6px">' + esc(ch.note || '') + '</div>' : '')
    + '<div class="sh-row" style="margin-top:12px"><label>缴费金额</label><input id="dam" type="number" step="0.01" value="' + amount + '"></div>'
    + '<div class="sh-row"><label>缴费方式</label><select id="dmt"><option value="1">微信</option><option value="2">支付宝</option><option value="3">银行转账</option><option value="4">现金</option></select></div>'
    + '<div class="sh-row"><label>凭证图片</label><input id="dimg" type="file" accept="image/*"><img id="dprev" class="thumb" hidden></div>'
    + '<button class="btn" id="dok">提交</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  let url = '';
  $('#dimg').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { url = await uploadImage(f); $('#dprev').src = url; $('#dprev').hidden = false; }
    catch(err) { toast(err.message,'err'); }
  };
  $('#dok').onclick = async () => {
    if (!url) return toast('请先选择并上传凭证图片','err');
    try { await POST('mine.billDeclare', {bill_id:Number(id), amount:Number($('#dam').value), method:Number($('#dmt').value), voucher:url});
      toast('已提交，等待房东确认','ok'); closeSheet(); RENDER.bills(); }
    catch(e) { toast(e.message,'err'); }
  };
}

async function tenantRepairs(){
  $('#page').innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('mine.myRepairs', {size:50});
    $('#page').innerHTML = '<button class="btn" id="newRep" style="margin-bottom:12px">+ 提交报修</button>'
      + (d.list.length ? d.list.map(r => '<div class="card">'
          + '<div class="top"><b>#' + r.id + ' ' + esc(r.type) + '</b>' + repairPill(r.status) + '</div>'
          + '<div class="meta">' + esc(r.content) + '</div>'
          + '<div class="meta">' + esc(r.created_at) + '　处理人：' + esc(r.handler||'待分配') + '</div>'
          + (r.feedback ? '<div class="meta">处理说明：' + esc(r.feedback) + '</div>' : '')
          + '</div>').join('') : '<div class="empty">还没有报修记录</div>');
    $('#newRep').onclick = newRepairSheet;
  } catch(e) { $('#page').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
}
function newRepairSheet(){
  openSheet('<h3>提交报修</h3>'
    + '<div class="sh-row"><label>问题类型</label><select id="rty"><option>水电</option><option>门窗</option><option>家电</option><option>墙面</option><option>其他</option></select></div>'
    + '<div class="sh-row"><label>问题描述</label><textarea id="rds" placeholder="请描述故障现象、发生时间"></textarea></div>'
    + '<div class="sh-row"><label>现场照片（选填，最多 3 张）</label><input id="rimg" type="file" accept="image/*" multiple>'
    + '<div id="rthumbs" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"></div></div>'
    + '<button class="btn" id="rsend">提交</button><button class="btn ghost" style="margin-top:8px" data-close>取消</button>');
  $('[data-close]').onclick = closeSheet;
  let urls = [];
  const paint = () => {
    $('#rthumbs').innerHTML = urls.map((u,i) => '<span style="position:relative;display:inline-block">'
      + '<img src="' + esc(u) + '" style="width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line)">'
      + '<a data-del="' + i + '" style="position:absolute;right:-6px;top:-6px;width:18px;height:18px;line-height:17px;text-align:center;background:#8d1c13;color:#fff;border-radius:50%;font-size:11px">×</a></span>').join('');
    document.querySelectorAll('#rthumbs [data-del]').forEach(a => a.onclick = () => { urls.splice(Number(a.dataset.del), 1); paint(); });
  };
  $('#rimg').onchange = async e => {
    const files = Array.from(e.target.files || []);
    for (const f of files) {
      if (urls.length >= 3) { toast('最多上传 3 张照片','err'); break; }
      try { urls.push(await uploadImage(f)); paint(); }
      catch(err) { toast(err.message,'err'); }
    }
    e.target.value = '';
  };
  $('#rsend').onclick = async () => {
    const content = $('#rds').value.trim();
    if (!content) return toast('请填写问题描述','err');
    try { await POST('repair.create', {type:$('#rty').value, content, images:urls, priority:2});
      toast('报修已提交','ok'); closeSheet(); RENDER.repairs(); }
    catch(e) { toast(e.message,'err'); }
  };
}

/* ---------- 启动 ---------- */
(async function boot(){
  try {
    const d = await GET('auth.me');
    S.user = d.user; S.csrf = d.csrf; S.role = d.user.role;
    startApp();
  } catch(e) { /* 未登录 */ }
})();
