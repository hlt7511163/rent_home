
/* =========================================================
   房东租赁管理系统 · 后台管理
   单文件前端，原生 JS，数据全部来自 /api/
   ========================================================= */
const CFG = { api: '/api/' };
const S = { user: null, csrf: '', view: 'dashboard', page: {}, sub: {} };

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = v => String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = v => (Number(v) || 0).toLocaleString('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:2});
const today = () => { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const curPeriod = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); };

function toast(msg, type){
  const t = $('#toast'); t.textContent = msg;
  t.className = 'toast on ' + (type||'');
  clearTimeout(t._tid);
  t._tid = setTimeout(()=>{ t.className='toast '+(type||''); }, 2400);
}

/* ---------- API ---------- */
async function api(route, params, method){
  // 读 GET，写 POST：由调用方显式指定，默认按 GET
  method = method || 'GET';
  let url = CFG.api + '?r=' + encodeURIComponent(route);
  const opt = { method, credentials:'same-origin', headers:{ 'Accept':'application/json' } };
  if (method === 'GET') {
    const q = new URLSearchParams();
    Object.entries(params || {}).forEach(([k,v]) => { if (v !== undefined && v !== null && v !== '') q.append(k, v); });
    if (q.toString()) url += '&' + q.toString();
  } else {
    opt.headers['Content-Type'] = 'application/json';
    opt.headers['X-CSRF-Token'] = S.csrf;
    opt.body = JSON.stringify(params || {});
  }
  const res = await fetch(url, opt);
  let j;
  try { j = await res.json(); } catch(e) { throw new Error('服务返回异常（HTTP ' + res.status + '）'); }
  if (j.code === 2001) { if (S.user) sessionLost(); throw new Error(j.msg || '未登录'); }
  if (j.code !== 0) throw new Error(j.msg || '请求失败');
  return j.data;
}
const GET  = (r,p) => api(r, p, 'GET');
const POST = (r,p) => api(r, p, 'POST');

function sessionLost(){
  S.user = null; S.csrf = '';
  $('#app').classList.remove('on');
  $('#loginPage').style.display = 'flex';
  toast('登录状态已失效，请重新登录', 'err');
}

/* ---------- 弹窗 ---------- */
function openDlg({title, body, okText, cancelText, onOk, wide, hideOk}){
  $('#dlgTitle').textContent = title;
  $('#dlgBody').innerHTML = body;
  $('#dlg').className = 'dlg ' + (wide ? 'wide' : '');
  const foot = $('#dlgFoot');
  foot.innerHTML = '';
  if (!hideOk) {
    const b = document.createElement('button'); b.className='btn'; b.textContent = okText || '保存';
    b.onclick = () => onOk && onOk(b);
    foot.appendChild(b);
  }
  const c = document.createElement('button'); c.className='btn ghost'; c.textContent = cancelText || '关闭';
  c.onclick = closeDlg; foot.appendChild(c);
  $('#mask').classList.add('on');
}
function closeDlg(){ $('#mask').classList.remove('on'); $('#dlgBody').innerHTML=''; }
$('#mask').addEventListener('click', e => { if (e.target.id === 'mask') closeDlg(); });
document.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeDlg(); });

/* ---------- 表单 ---------- */
function formHTML(fields){
  return '<div class="form-grid">' + fields.map(f => {
    if (f.html !== undefined) return '<div class="fi ' + (f.full ? 'full':'') + '">' + f.html + '</div>';
    let ctrl;
    if (f.type === 'select') {
      ctrl = '<select data-k="' + f.k + '">' + (f.options||[]).map(o =>
        '<option value="' + esc(o.v) + '"' + (String(o.v) === String(f.value ?? '') ? ' selected' : '') + '>' + esc(o.t) + '</option>').join('') + '</select>';
    } else if (f.type === 'textarea') {
      ctrl = '<textarea data-k="' + f.k + '" rows="' + (f.rows||3) + '" placeholder="' + esc(f.ph||'') + '">' + esc(f.value ?? '') + '</textarea>';
    } else {
      ctrl = '<input data-k="' + f.k + '" type="' + (f.type||'text') + '" value="' + esc(f.value ?? '') + '" placeholder="' + esc(f.ph||'') + '"'
             + (f.step ? ' step="' + f.step + '"' : '') + (f.type==='number' ? ' min="0"' : '') + '>';
    }
    return '<label class="fi ' + (f.full ? 'full':'') + '"><span>' + esc(f.label) + (f.req ? '<i>*</i>' : '') + '</span>' + ctrl + '</label>';
  }).join('') + '</div>';
}
function readForm(root){
  const out = {};
  root.querySelectorAll('[data-k]').forEach(el => {
    out[el.dataset.k] = el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value.trim();
  });
  return out;
}
function need(obj, keys){
  for (const k of keys) { if (obj[k] === null || obj[k] === undefined || obj[k] === '') { toast('请填写：' + k, 'err'); return false; } }
  return true;
}

/* ---------- 可搜索下拉 ----------
   把页面里所有 select 包一层“输入框 + 候选面板”，
   原 select 隐藏但仍是数据源（data-k / id / value 全部照旧），
   所以 readForm、筛选、事件委托都不用改。
*/
const SS = { open: null };
function enhanceSelect(sel){
  if (!sel || sel.dataset.ssDone || sel.classList.contains('ss-hide')) return;
  sel.dataset.ssDone = '1';
  const wrap = document.createElement('div');
  wrap.className = 'ss';
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'ss-inp'; inp.autocomplete = 'off';
  inp.placeholder = '输入关键词搜索…';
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
    const list = kw ? all.filter(o => (o.textContent || '').toLowerCase().indexOf(kw.toLowerCase()) > -1) : all;
    items = list;
    panel.innerHTML = list.length
      ? list.map((o, i) => '<div class="ss-opt' + (o.value === sel.value ? ' act' : '') + (o.value === '' ? ' empty' : '') + '" data-i="' + i + '">' + esc(o.textContent) + '</div>').join('')
      : '<div class="ss-none">无匹配项</div>';
  }
  function openPanel(){
    paint(inp.value && inp.value !== curText() ? inp.value : '');
    panel.classList.add('on');
    SS.open = close;
  }
  function close(){ panel.classList.remove('on'); inp.value = curText(); if (SS.open === close) SS.open = null; }
  function pick(opt){
    if (!opt) return;
    sel.value = opt.value;
    inp.value = opt.textContent;
    panel.classList.remove('on');
    if (SS.open === close) SS.open = null;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  inp.addEventListener('focus', openPanel);
  inp.addEventListener('click', () => { if (!panel.classList.contains('on')) openPanel(); });
  inp.addEventListener('input', () => { paint(inp.value); panel.classList.add('on'); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); pick(items[0]); }
    else if (e.key === 'Escape') { close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); const a = panel.querySelector('.ss-opt.act'); (a ? a.nextElementSibling : panel.querySelector('.ss-opt'))?.classList.add('act'); }
  });
  inp.addEventListener('blur', () => setTimeout(close, 150));
  panel.addEventListener('mousedown', e => {
    const d = e.target.closest('.ss-opt'); if (!d) return;
    e.preventDefault();
    pick(items[Number(d.dataset.i)]);
  });
  // 代码里改 select 值时同步显示
  sel.addEventListener('change', () => { if (document.activeElement !== inp) inp.value = curText(); });
}
function enhanceSelects(root){
  const scope = root && root.querySelectorAll ? root : document;
  if (scope.tagName === 'SELECT') enhanceSelect(scope);
  scope.querySelectorAll && scope.querySelectorAll('select').forEach(enhanceSelect);
}
new MutationObserver(muts => {
  for (const m of muts) for (const n of m.addedNodes) {
    if (n.nodeType === 1) enhanceSelects(n);
  }
}).observe(document.body, { childList: true, subtree: true });

/* ---------- 验证码按钮（60 秒倒计时） ---------- */
function bindCodeBtn(btn, sendFn){
  let left = 0, timer = null;
  btn.addEventListener('click', async () => {
    if (left > 0 || btn.disabled) return;
    btn.disabled = true; btn.textContent = '发送中…';
    try {
      const d = await sendFn();
      toast('验证码已发送' + (d && d.email ? '至 ' + d.email : '') + '，10 分钟内有效', 'ok');
      left = 60; btn.textContent = left + ' 秒后重发';
      timer = setInterval(() => {
        left--;
        if (left <= 0) { clearInterval(timer); timer = null; btn.disabled = false; btn.textContent = '重新获取'; }
        else btn.textContent = left + ' 秒后重发';
      }, 1000);
    } catch(e) {
      toast(e.message, 'err');
      btn.disabled = false; btn.textContent = '获取验证码';
    }
  });
}

/* ---------- 表格 / 分页 ---------- */
function tableHTML(cols, rows, emptyText){
  if (!rows || !rows.length) return '<div class="empty">' + (emptyText || '暂无数据') + '</div>';
  return '<div class="tbl-wrap"><table><thead><tr>' + cols.map(c => '<th' + (c.w ? ' style="width:'+c.w+'"' : '') + '>' + c.t + '</th>').join('') + '</tr></thead><tbody>'
    + rows.map((r, i) => '<tr>' + cols.map(c => '<td>' + (c.f ? c.f(r, i) : esc(r[c.k])) + '</td>').join('') + '</tr>').join('')
    + '</tbody></table></div>';
}
function pagerHTML(data, actName){
  if (!data || data.total === undefined) return '';
  return '<div class="pager"><span>共 ' + data.total + ' 条 · 第 ' + data.page + '/' + Math.max(data.pages,1) + ' 页</span>'
    + '<button class="btn ghost sm"' + (data.page <= 1 ? ' disabled' : '') + ' data-act="' + actName + '" data-arg=\'{"page":' + (data.page-1) + '}\'>上一页</button>'
    + '<button class="btn ghost sm"' + (data.page >= data.pages ? ' disabled' : '') + ' data-act="' + actName + '" data-arg=\'{"page":' + (data.page+1) + '}\'>下一页</button></div>';
}

/* ---------- 动作注册 ---------- */
const ACT = {};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  let arg = {};
  try { arg = el.dataset.arg ? JSON.parse(el.dataset.arg) : {}; } catch(err) { arg = {}; }
  fn(arg, el);
});

/* ---------- 导航 ---------- */
const NAV = [
  { group:'运营', items:[
    ['dashboard','工作台','▤'],
    ['houses','房源管理','🏢'],
    ['tenants','租客档案','👥'],
    ['contracts','租赁合同','📄'],
  ]},
  { group:'收支', items:[
    ['bills','账单收款','💰'],
    ['meters','水电抄表','🔢'],
    ['reports','经营报表','📊'],
  ]},
  { group:'服务', items:[
    ['repairs','报修工单','🔧'],
    ['notices','通知公告','📢'],
  ]},
  { group:'系统', items:[
    ['sysUsers','账号管理','🔐'],
    ['sysLogs','审计日志','🗂'],
    ['sysSessions','在线会话','🖥'],
    ['sysConfig','系统参数','⚙'],
    ['sysMail','邮件设置','✉'],
  ]},
];
const TITLES = { dashboard:'工作台', houses:'房源管理', tenants:'租客档案', contracts:'租赁合同',
  bills:'账单与收款', meters:'水电抄表', reports:'经营报表', repairs:'报修工单', notices:'通知公告',
  sysUsers:'账号管理', sysLogs:'审计日志', sysSessions:'在线会话', sysConfig:'系统参数', sysMail:'邮件设置' };
const CRUMBS = { dashboard:'总览', houses:'楼栋 / 房间', tenants:'租客信息', contracts:'签订 / 续租 / 终止',
  bills:'应收 / 实收 / 催缴', meters:'读数 / 自动算费', reports:'收入 / 出租率 / 欠费', repairs:'派单 / 处理',
  notices:'租客端可见', sysUsers:'角色与权限', sysLogs:'操作 / 登录留痕', sysSessions:'强制下线', sysConfig:'业务参数',
  sysMail:'发件服务器（改密验证码）' };

function renderNav(){
  const role = S.user ? S.user.role : 'landlord';
  $('#nav').innerHTML = NAV.map(g => {
    if (role !== 'admin' && g.group === '系统') return '';
    return '<div class="nav-group">' + g.group + '</div>' + g.items.map(([k,t,i]) =>
      '<a data-view="' + k + '" class="' + (S.view===k?'on':'') + '"><span class="ic">' + i + '</span>' + t + '</a>').join('');
  }).join('');
  $$('#nav a').forEach(a => a.onclick = () => go(a.dataset.view));
}

function go(view){
  S.view = view;
  $('#viewTitle').textContent = TITLES[view] || view;
  $('#viewCrumb').textContent = CRUMBS[view] || '';
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.view === view));
  $('#side').classList.remove('on');
  const fn = VIEWS[view];
  if (fn) fn();
}

/* =========================================================
   视图
   ========================================================= */
const VIEWS = {};

/* ---------- 工作台 ---------- */
VIEWS.dashboard = async () => {
  const box = $('#content');
  box.innerHTML = '<div class="empty">加载中…</div>';
  let d;
  try { d = await GET('dashboard.summary'); } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; return; }

  const max = Math.max.apply(null, d.trend.map(x => Number(x.amount))) || 1;
  const bars = d.trend.map(x => {
    const h = Math.max(3, Math.round(Number(x.amount) / max * 100));
    return '<div class="b"><i style="height:' + h + '%" title="' + money(x.amount) + ' 元"></i><span>' + x.month.slice(5) + '月</span></div>';
  }).join('');

  const dist = d.room_dist;
  const total = (dist.vacant + dist.rented + dist.repair) || 1;
  const p1 = dist.rented / total * 100, p2 = p1 + dist.vacant / total * 100;
  const donut = 'conic-gradient(var(--brand) 0 ' + p1 + '%, #cfd9d6 ' + p1 + '% ' + p2 + '%, #f0b46b ' + p2 + '% 100%)';

  const billPill = st => ({1:'<span class="pill g">已收</span>',0:'<span class="pill a">未收</span>',2:'<span class="pill r">逾期</span>',3:'<span class="pill n">已减免</span>'}[st] || '');
  const repPill = st => ({0:'<span class="pill r">待处理</span>',1:'<span class="pill a">处理中</span>',2:'<span class="pill g">已完成</span>',3:'<span class="pill n">已关闭</span>'}[st] || '');

  box.innerHTML =
    (S.user.role === 'tenant' ? '' : '') +
    '<div class="grid-kpi">'
      + kpi('房间总数', d.room.total, '间', '已租 ' + d.room.rented + ' · 空置 ' + d.room.vacant, '')
      + kpi('出租率', d.occupancy, '%', '维修中 ' + d.room.repair + ' 间', 'green')
      + kpi('本月应收', money(d.month.amount), '元', d.month.period + ' · ' + d.month.count + ' 笔', '')
      + kpi('本月未收', money(d.month.unpaid), '元', '累计欠费 ' + money(d.arrears.amount) + ' 元', 'red')
    + '</div>'
    + '<div class="row2">'
      + '<div class="card"><h3>近 6 个月实收 <span class="tag-mini">按收款流水统计</span></h3><div class="bars">' + bars + '</div></div>'
      + '<div class="card"><h3>房间状态</h3><div class="donut-wrap"><div class="donut" style="background:' + donut + '"></div>'
        + '<div class="legend">'
          + '<div><i style="background:var(--brand)"></i>已出租 ' + dist.rented + ' 间</div>'
          + '<div><i style="background:#cfd9d6"></i>空置 ' + dist.vacant + ' 间</div>'
          + '<div><i style="background:#f0b46b"></i>维修中 ' + dist.repair + ' 间</div>'
          + '<div style="margin-top:8px;color:var(--ink-3)">待处理报修 <b style="color:var(--amber)">' + d.repair_pending + '</b> 单</div>'
          + '<div style="color:var(--ink-3)">30 天内到期合同 <b style="color:var(--red)">' + d.expiring_30d + '</b> 份</div>'
        + '</div></div></div>'
    + '</div>'
    + '<div class="row2">'
      + '<div class="card"><h3>最近账单 <a style="margin-left:auto;font-size:12px" data-act="goto" data-arg=\'{"v":"bills"}\'>查看全部</a></h3>'
        + '<div class="mini-list">' + (d.recent_bills.length ? d.recent_bills.map(b =>
            '<div class="mini-item"><span class="nm">' + esc(b.building_name) + ' ' + esc(b.room_code) + ' · ' + esc(b.period) + '</span>'
            + '<span class="money">¥' + money(b.amount) + '</span>' + billPill(b.status) + '</div>').join('') : '<div class="empty">暂无</div>')
        + '</div></div>'
      + '<div class="card"><h3>待办报修 <a style="margin-left:auto;font-size:12px" data-act="goto" data-arg=\'{"v":"repairs"}\'>查看全部</a></h3>'
        + '<div class="mini-list">' + (d.recent_repairs.length ? d.recent_repairs.map(r =>
            '<div class="mini-item"><span class="nm">' + esc(r.building_name) + ' ' + esc(r.room_code) + ' · ' + esc(r.content) + '</span>' + repPill(r.status) + '</div>').join('') : '<div class="empty">暂无</div>')
        + '</div></div>'
    + '</div>';
};
function kpi(k, v, unit, foot, cls){
  return '<div class="kpi ' + (cls||'') + '"><div class="k">' + k + '</div><div class="v">' + v + '<small>' + (unit||'') + '</small></div><div class="foot">' + esc(foot||'') + '</div></div>';
}
ACT.goto = a => go(a.v);

/* ---------- 房源 ---------- */
VIEWS.houses = async () => {
  const box = $('#content');
  S.sub.house = Object.assign({ building_id:'', status:'', keyword:'', page:1 }, S.sub.house || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const [bs, rooms] = await Promise.all([
      GET('house.buildings'),
      GET('house.rooms', { building_id:S.sub.house.building_id, status:S.sub.house.status, keyword:S.sub.house.keyword, page:S.sub.house.page, size:20 })
    ]);
    const chips = '<div class="toolbar">'
      + '<button class="chip ' + (!S.sub.house.building_id?'on':'') + '" data-act="houseFilter" data-arg=\'{"building_id":""}\'>全部楼栋</button>'
      + bs.list.map(b => '<button class="chip ' + (String(S.sub.house.building_id)===String(b.id)?'on':'') + '" data-act="houseFilter" data-arg=\'{"building_id":"' + b.id + '"}\'>'
          + esc(b.name) + ' <small style="opacity:.7">' + b.rented_count + '/' + b.room_count + '</small></button>').join('')
      + '<button class="chip" data-act="buildingEdit" data-arg=\'{}\'>+ 楼栋</button>'
      + '<div class="sp"></div>'
      + '<select class="inp" id="hfStatus"><option value="">全部状态</option><option value="1">空置</option><option value="2">已出租</option><option value="3">维修中</option></select>'
      + '<input class="inp" id="hfKw" placeholder="搜房号/楼栋/租客" value="' + esc(S.sub.house.keyword) + '">'
      + '<button class="btn" data-act="roomEdit" data-arg=\'{}\'>+ 新增房间</button></div>';

    const stPill = s => s===2 ? '<span class="pill g">已出租</span>' : (s===3 ? '<span class="pill a">维修中</span>' : '<span class="pill n">空置</span>');
    const cols = [
      {t:'楼栋 / 房号', f:r => '<div><b>' + esc(r.building_name) + ' ' + esc(r.code) + '</b></div><div class="muted" style="font-size:11.5px">' + esc(r.layout||'') + ' · ' + esc(r.area) + '㎡</div>'},
      {t:'月租 / 押金', f:r => '<div class="money">¥' + money(r.rent) + '</div><div class="muted" style="font-size:11.5px">押 ' + money(r.deposit) + '</div>'},
      {t:'水/电单价', f:r => '<span class="mono">' + r.water_price + ' / ' + r.elec_price + '</span>'},
      {t:'状态', f:r => stPill(r.status)},
      {t:'在租租客', f:r => r.tenant_name ? esc(r.tenant_name) + '<div class="muted" style="font-size:11.5px">到期 ' + esc(r.end_date||'—') + '</div>' : '<span class="muted">—</span>'},
      {t:'操作', w:'150px', f:r => '<div class="op">'
        + '<a data-act="roomDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a>'
        + '<a data-act="roomEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a>'
        + '<a class="del" data-act="roomDel" data-arg=\'{"id":' + r.id + '}\'>删除</a></div>'}
    ];
    box.innerHTML = chips + tableHTML(cols, rooms.list, '暂无房间，先添加楼栋和房间') + pagerHTML(rooms, 'housePage');
    $('#hfStatus').value = S.sub.house.status;
    $('#hfStatus').onchange = e => { S.sub.house.status = e.target.value; S.sub.house.page=1; VIEWS.houses(); };
    $('#hfKw').onkeydown = e => { if (e.key==='Enter'){ S.sub.house.keyword = e.target.value.trim(); S.sub.house.page=1; VIEWS.houses(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.houseFilter = a => { S.sub.house.building_id = a.building_id; S.sub.house.page = 1; VIEWS.houses(); };
ACT.housePage = a => { S.sub.house.page = a.page; VIEWS.houses(); };

ACT.buildingEdit = async a => {
  let b = {name:'', address:'', remark:'', status:1};
  if (a.id) {
    try { const bs = await GET('house.buildings'); b = bs.list.find(x => Number(x.id)===Number(a.id)) || b; } catch(e) { return toast(e.message,'err'); }
  }
  openDlg({ title: a.id ? '编辑楼栋' : '新增楼栋', body: formHTML([
    {k:'name', label:'楼栋名称', value:b.name, req:true, ph:'如：悦景公寓'},
    {k:'address', label:'地址', value:b.address, ph:'如：宝安区新湖路 88 号'},
    {k:'status', label:'状态', type:'select', value:b.status, options:[{v:1,t:'正常'},{v:0,t:'停用'}]},
    {k:'remark', label:'备注', value:b.remark, full:true},
  ]), onOk: async (btn) => {
    const f = readForm($('#dlgBody'));
    if (!f.name) return toast('请填写楼栋名称','err');
    try { await POST('house.buildingSave', Object.assign({id:a.id||0}, f)); toast('已保存','ok'); closeDlg(); VIEWS.houses(); }
    catch(e) { toast(e.message,'err'); }
  }});
};

ACT.roomEdit = async a => {
  let room = { building_id:'', code:'', layout:'', area:'', rent:'', deposit:'', water_price:4.5, elec_price:1.2, water_no:'', elec_no:'', remark:'', status:1 };
  const bs = await GET('house.buildings');
  if (a.id) { const d = await GET('house.roomDetail', {id:a.id}); room = d.room; }
  const bOpts = bs.list.map(b => ({v:b.id, t:b.name}));
  openDlg({ title: a.id ? '编辑房间' : '新增房间', body: formHTML([
    {k:'building_id', label:'所属楼栋', type:'select', value:room.building_id, options:bOpts, req:true},
    {k:'code', label:'房号', value:room.code, req:true, ph:'如 1201'},
    {k:'layout', label:'户型', value:room.layout, ph:'如 2室1厅'},
    {k:'area', label:'面积（㎡）', type:'number', step:'0.01', value:room.area},
    {k:'rent', label:'月租金（元）', type:'number', step:'0.01', value:room.rent, req:true},
    {k:'deposit', label:'押金（元）', type:'number', step:'0.01', value:room.deposit},
    {k:'water_price', label:'水费单价（元/吨）', type:'number', step:'0.01', value:room.water_price},
    {k:'elec_price', label:'电费单价（元/度）', type:'number', step:'0.01', value:room.elec_price},
    {k:'water_no', label:'水表编号', value:room.water_no},
    {k:'elec_no', label:'电表编号', value:room.elec_no},
    {k:'remark', label:'备注', value:room.remark, full:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.code || !f.building_id) return toast('请选择楼栋并填写房号','err');
    try { await POST('house.roomSave', Object.assign({id:a.id||0}, f)); toast('已保存','ok'); closeDlg(); VIEWS.houses(); }
    catch(e) { toast(e.message,'err'); }
  }});
};
ACT.roomDetail = async a => {
  const d = await GET('house.roomDetail', {id:a.id});
  const r = d.room, c = d.contract;
  const bills = d.bills.map(b => '<div class="mini-item"><span class="nm">' + esc(b.period) + ' · ' + ['','租金','水费','电费','物业费','其他'][b.type] + '</span><span class="money">¥' + money(b.amount) + '</span>'
    + '<span class="pill ' + (b.status===1?'g':(b.status===2?'r':'a')) + '">' + ['未收','已收','逾期','已减免'][b.status] + '</span></div>').join('') || '<div class="empty">暂无账单</div>';
  openDlg({ title:'房间详情 · ' + esc(r.building_name) + ' ' + esc(r.code), wide:true, hideOk:true,
    body: '<dl class="kv">'
      + '<dt>楼栋</dt><dd>' + esc(r.building_name) + '（' + esc(r.address||'') + '）</dd>'
      + '<dt>房号 / 户型</dt><dd>' + esc(r.code) + ' / ' + esc(r.layout) + ' / ' + esc(r.area) + '㎡</dd>'
      + '<dt>月租 / 押金</dt><dd class="money">¥' + money(r.rent) + ' / ¥' + money(r.deposit) + '</dd>'
      + '<dt>水电单价</dt><dd>' + r.water_price + ' 元/吨 · ' + r.elec_price + ' 元/度</dd>'
      + '<dt>表号</dt><dd>' + esc(r.water_no||'—') + ' / ' + esc(r.elec_no||'—') + '</dd>'
      + '<dt>当前合同</dt><dd>' + (c ? esc(c.contract_no) + ' · ' + esc(c.tenant_name) + ' · ' + esc(c.start_date) + ' ~ ' + esc(c.end_date) : '<span class="muted">无</span>') + '</dd>'
      + '<dt>备注</dt><dd>' + esc(r.remark||'—') + '</dd>'
      + '</dl><div style="margin:16px 0 8px;font-weight:600;font-size:13px">近期账单</div><div class="mini-list">' + bills + '</div>'});
};
ACT.roomDel = async a => {
  if (!confirm('确定删除该房间？删除后不可恢复。')) return;
  try { await POST('house.roomDelete', {id:a.id}); toast('已删除','ok'); VIEWS.houses(); } catch(e) { toast(e.message,'err'); }
};

/* ---------- 租客 ---------- */
VIEWS.tenants = async () => {
  const box = $('#content'); S.sub.tenant = Object.assign({keyword:'', page:1}, S.sub.tenant || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('tenant.list', S.sub.tenant);
    const cols = [
      {t:'姓名', f:r => '<b>' + esc(r.name) + '</b> <span class="pill ' + (r.gender===2?'n':'b') + '" style="margin-left:4px">' + (r.gender===2?'女':(r.gender===1?'男':'—')) + '</span>'},
      {t:'手机号', k:'phone'},
      {t:'租住房间', f:r => r.room_name ? esc(r.room_name) : '<span class="muted">未在租</span>'},
      {t:'状态', f:r => r.status===1 ? '<span class="pill g">在租</span>' : '<span class="pill n">已退租</span>'},
      {t:'证件', f:r => r.id_card_state ? '<span class="pill b">已录入</span>' : '<span class="muted">未录入</span>'},
      {t:'紧急联系人', f:r => esc(r.emergency_name||'—') + '<div class="muted" style="font-size:11.5px">' + esc(r.emergency_phone||'') + '</div>'},
      {t:'操作', w:'140px', f:r => '<div class="op"><a data-act="tenantDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a><a data-act="tenantEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a><a class="del" data-act="tenantDel" data-arg=\'{"id":' + r.id + '}\'>删除</a></div>'}
    ];
    box.innerHTML = '<div class="toolbar"><input class="inp" id="tw" placeholder="姓名或手机号" value="' + esc(S.sub.tenant.keyword) + '">'
      + '<div class="sp"></div><button class="btn" data-act="tenantEdit" data-arg=\'{}\'>+ 新增租客</button></div>'
      + tableHTML(cols, d.list) + pagerHTML(d, 'tenantPage');
    $('#tw').onkeydown = e => { if (e.key === 'Enter') { S.sub.tenant.keyword = e.target.value.trim(); S.sub.tenant.page = 1; VIEWS.tenants(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.tenantPage = a => { S.sub.tenant.page = a.page; VIEWS.tenants(); };
ACT.tenantEdit = async a => {
  let t = {name:'', phone:'', gender:0, emergency_name:'', emergency_phone:'', remark:'', status:1};
  if (a.id) { const d = await GET('tenant.detail', {id:a.id}); t = d.tenant; }
  openDlg({ title:a.id?'编辑租客':'新增租客', body: formHTML([
    {k:'name', label:'姓名', value:t.name, req:true},
    {k:'phone', label:'手机号', value:t.phone, ph:'11 位手机号'},
    {k:'gender', label:'性别', type:'select', value:t.gender, options:[{v:0,t:'未填'},{v:1,t:'男'},{v:2,t:'女'}]},
    {k:'id_card', label:'身份证号', value:'', ph:a.id?'不修改请留空':'18 位身份证号'},
    {k:'emergency_name', label:'紧急联系人', value:t.emergency_name},
    {k:'emergency_phone', label:'紧急联系电话', value:t.emergency_phone},
    {k:'status', label:'状态', type:'select', value:t.status, options:[{v:1,t:'在租'},{v:0,t:'已退租'}]},
    {k:'remark', label:'备注', value:t.remark, full:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.name) return toast('请填写姓名','err');
    try { await POST('tenant.save', Object.assign({id:a.id||0}, f)); toast('已保存','ok'); closeDlg(); VIEWS.tenants(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.tenantDetail = async a => {
  const d = await GET('tenant.detail', {id:a.id});
  const t = d.tenant;
  const cs = d.contracts.map(c => '<div class="mini-item"><span class="nm">' + esc(c.contract_no) + ' · ' + esc(c.building_name) + ' ' + esc(c.code) + '</span>'
    + '<span class="muted">' + esc(c.start_date) + '~' + esc(c.end_date) + '</span><span class="money">¥' + money(c.rent) + '</span></div>').join('') || '<div class="empty">暂无合同</div>';
  openDlg({ title:'租客详情', hideOk:true, body: '<dl class="kv">'
    + '<dt>姓名</dt><dd>' + esc(t.name) + '</dd><dt>手机号</dt><dd>' + esc(t.phone) + '</dd>'
    + '<dt>身份证号</dt><dd>' + esc(t.id_card_masked || '未录入') + ' <span class="muted" style="font-size:11px">（脱敏展示）</span></dd>'
    + '<dt>紧急联系人</dt><dd>' + esc(t.emergency_name||'—') + ' ' + esc(t.emergency_phone||'') + '</dd>'
    + '<dt>备注</dt><dd>' + esc(t.remark||'—') + '</dd></dl>'
    + '<div style="margin:16px 0 8px;font-weight:600;font-size:13px">合同记录</div><div class="mini-list">' + cs + '</div>'});
};
ACT.tenantDel = async a => {
  if (!confirm('确定删除该租客档案？')) return;
  try { await POST('tenant.delete', {id:a.id}); toast('已删除','ok'); VIEWS.tenants(); } catch(e) { toast(e.message,'err'); }
};

/* ---------- 合同 ---------- */
VIEWS.contracts = async () => {
  const box = $('#content'); S.sub.contract = Object.assign({status:'', keyword:'', expiring:0, page:1}, S.sub.contract || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('contract.list', S.sub.contract);
    const st = s => ({1:'<span class="pill g">生效中</span>',2:'<span class="pill n">已到期</span>',3:'<span class="pill r">已终止</span>',4:'<span class="pill b">待生效</span>'}[s] || '');
    const cols = [
      {t:'合同号', f:r => '<b class="mono">' + esc(r.contract_no) + '</b>'},
      {t:'房间', f:r => esc(r.building_name) + ' ' + esc(r.room_code)},
      {t:'租客', f:r => esc(r.tenant_name) + '<div class="muted" style="font-size:11.5px">' + esc(r.tenant_phone) + '</div>'},
      {t:'租期', f:r => esc(r.start_date) + '<div class="muted" style="font-size:11.5px">至 ' + esc(r.end_date) + '</div>'},
      {t:'月租', f:r => '<span class="money">¥' + money(r.rent) + '</span><div class="muted" style="font-size:11.5px">' + ('付' + r.pay_cycle + '个月') + '</div>'},
      {t:'剩余', f:r => r.status===1 ? (Number(r.days_left) <= 30 ? '<span class="pill r">' + r.days_left + ' 天</span>' : '<span class="muted">' + r.days_left + ' 天</span>') : '<span class="muted">—</span>'},
      {t:'状态', f:r => st(r.status)},
      {t:'操作', w:'170px', f:r => '<div class="op"><a data-act="contractDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a>'
        + (r.status===1||r.status===2 ? '<a data-act="contractRenew" data-arg=\'{"id":' + r.id + '}\'>续租</a>' : '')
        + (r.status===1||r.status===4 ? '<a class="del" data-act="contractStop" data-arg=\'{"id":' + r.id + '}\'>终止</a>' : '') + '</div>'}
    ];
    const chips = ['','1','2','3','4'].map((v,i) =>
      '<button class="chip ' + (String(S.sub.contract.status)===v?'on':'') + '" data-act="contractFilter" data-arg=\'{"status":"' + v + '"}\'>'
      + ['全部','生效中','已到期','已终止','待生效'][i] + '</button>').join('');
    box.innerHTML = '<div class="toolbar">' + chips
      + '<button class="chip ' + (S.sub.contract.expiring?'on':'') + '" data-act="contractExpiring" data-arg=\'{}\'>30 天内到期</button>'
      + '<div class="sp"></div><input class="inp" id="cw" placeholder="合同号/租客/房号" value="' + esc(S.sub.contract.keyword) + '">'
      + '<button class="btn" data-act="contractNew" data-arg=\'{}\'>+ 新建合同</button></div>'
      + tableHTML(cols, d.list) + pagerHTML(d, 'contractPage');
    $('#cw').onkeydown = e => { if (e.key==='Enter'){ S.sub.contract.keyword = e.target.value.trim(); S.sub.contract.page=1; VIEWS.contracts(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.contractFilter = a => { S.sub.contract.status = a.status; S.sub.contract.page=1; VIEWS.contracts(); };
ACT.contractExpiring = () => { S.sub.contract.expiring = S.sub.contract.expiring ? 0 : 1; S.sub.contract.page=1; VIEWS.contracts(); };
ACT.contractPage = a => { S.sub.contract.page = a.page; VIEWS.contracts(); };

ACT.contractNew = async () => {
  const [rooms, tenants] = await Promise.all([GET('house.rooms', {size:100}), GET('tenant.list', {size:100})]);
  const rOpts = rooms.list.map(r => ({v:r.id, t:r.building_name + ' ' + r.code + '（' + money(r.rent) + ' 元/月）'}));
  const tOpts = tenants.list.map(t => ({v:t.id, t:t.name + ' ' + t.phone}));
  if (!rOpts.length || !tOpts.length) return toast('请先添加房间和租客','err');
  openDlg({ title:'新建租赁合同', wide:true, body: formHTML([
    {k:'room_id', label:'出租房间', type:'select', options:rOpts, value:rOpts[0].v, req:true},
    {k:'tenant_id', label:'租客', type:'select', options:tOpts, value:tOpts[0].v, req:true},
    {k:'start_date', label:'起租日期', type:'date', value:today(), req:true},
    {k:'end_date', label:'到期日期', type:'date', value:(function(){const d=new Date();d.setFullYear(d.getFullYear()+1);return d.toISOString().slice(0,10);})(), req:true},
    {k:'rent', label:'月租金（元）', type:'number', step:'0.01', value:''},
    {k:'deposit', label:'押金（元）', type:'number', step:'0.01', value:''},
    {k:'pay_cycle', label:'付款周期', type:'select', value:1, options:[{v:1,t:'月付'},{v:3,t:'季付'},{v:6,t:'半年付'},{v:12,t:'年付'}]},
    {k:'sign_date', label:'签订日期', type:'date', value:today()},
    {k:'remark', label:'补充条款 / 备注', full:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('contract.save', Object.assign({id:0}, f)); toast('合同已创建','ok'); closeDlg(); VIEWS.contracts(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.contractDetail = async a => {
  const d = await GET('contract.detail', {id:a.id});
  const c = d.contract;
  const bills = d.bills.map(b => '<div class="mini-item"><span class="nm">' + esc(b.period) + ' · ' + ['','租金','水费','电费','物业费','其他'][b.type] + '</span><span class="money">¥' + money(b.amount) + '</span><span class="pill ' + (b.status===1?'g':(b.status===2?'r':'a')) + '">' + ['未收','已收','逾期','已减免'][b.status] + '</span></div>').join('') || '<div class="empty">暂无账单</div>';
  openDlg({ title:'合同 ' + esc(c.contract_no), wide:true, hideOk:true,
    body: '<dl class="kv"><dt>房间</dt><dd>' + esc(c.building_name) + ' ' + esc(c.room_code) + '</dd>'
      + '<dt>租客</dt><dd>' + esc(c.tenant_name) + ' ' + esc(c.tenant_phone) + '</dd>'
      + '<dt>租期</dt><dd>' + esc(c.start_date) + ' ~ ' + esc(c.end_date) + '</dd>'
      + '<dt>租金 / 押金</dt><dd class="money">¥' + money(c.rent) + ' / ¥' + money(c.deposit) + '</dd>'
      + '<dt>付款周期</dt><dd>' + '每 ' + c.pay_cycle + ' 个月一付' + '</dd>'
      + '<dt>状态</dt><dd>' + ['','生效中','已到期','已终止','待生效'][c.status] + (c.terminated_at ? '（' + esc(c.terminated_at) + '）' : '') + '</dd>'
      + '<dt>备注</dt><dd>' + esc(c.remark||'—') + '</dd></dl>'
      + '<div style="margin:16px 0 8px;font-weight:600;font-size:13px">账单记录</div><div class="mini-list">' + bills + '</div>'});
};
ACT.contractRenew = a => {
  openDlg({ title:'续租', body: formHTML([
    {k:'months', label:'续租时长（月）', type:'number', value:12, req:true},
  ]) + '<div class="hint">续租将自动生成一份新合同，起始日为原合同到期次日；原合同置为「已到期」。</div>', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { const r = await POST('contract.renew', {id:a.id, months:f.months}); toast('新合同 ' + r.contract_no + ' 已创建','ok'); closeDlg(); VIEWS.contracts(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.contractStop = a => {
  openDlg({ title:'终止合同', body: formHTML([
    {k:'reason', label:'终止原因', type:'textarea', value:'租客提前退租', full:true},
  ]) + '<div class="hint">终止后房间自动置为空置，租客置为退租；未结账单仍保留，请另行处理。</div>', okText:'确认终止', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('contract.terminate', {id:a.id, reason:f.reason||'协商终止'}); toast('合同已终止','ok'); closeDlg(); VIEWS.contracts(); } catch(e) { toast(e.message,'err'); }
  }});
};

/* ---------- 账单 ---------- */
VIEWS.bills = async () => {
  const box = $('#content');
  S.sub.bill = Object.assign({period:curPeriod(), status:'', type:'', keyword:'', page:1}, S.sub.bill || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('bill.list', S.sub.bill);
    const tp = {1:'租金','2':'水费',3:'电费',4:'物业费',5:'其他'};
    const st = s => ({0:'<span class="pill a">未收</span>',1:'<span class="pill g">已收</span>',2:'<span class="pill r">逾期</span>',3:'<span class="pill n">已减免</span>'}[s] || '');
    const cols = [
      {t:'账单号', f:r => '<span class="mono">' + esc(r.bill_no) + '</span>'},
      {t:'房间', f:r => esc(r.building_name) + ' ' + esc(r.room_code)},
      {t:'租客', f:r => esc(r.tenant_name||'—')},
      {t:'类型', f:r => tp[r.type] || '其他'},
      {t:'账期', k:'period'},
      {t:'金额', f:r => '<span class="money">¥' + money(r.amount) + '</span>'},
      {t:'已收', f:r => '<span class="money ' + (Number(r.paid_amount) > 0 ? '' : 'muted') + '">¥' + money(r.paid_amount) + '</span>'},
      {t:'应收日', k:'due_date'},
      {t:'状态', f:r => st(r.status)},
      {t:'操作', w:'200px', f:r => '<div class="op">'
        + (r.status !== 1 && r.status !== 3 ? '<a data-act="billPay" data-arg=\'{"id":' + r.id + ',"left":' + (Number(r.amount)-Number(r.paid_amount)).toFixed(2) + '}\'>收款</a>' : '')
        + (r.status !== 1 ? '<a data-act="billDiscount" data-arg=\'{"id":' + r.id + ',"amount":' + r.amount + '}\'>减免</a>' : '')
        + '<a data-act="billPayments" data-arg=\'{"id":' + r.id + ',"no":"' + esc(r.bill_no) + '"}\'>流水</a>'
        + (r.status !== 1 && Number(r.paid_amount) === 0 ? '<a class="del" data-act="billDel" data-arg=\'{"id":' + r.id + '}\'>删除</a>' : '')
        + '</div>'}
    ];
    box.innerHTML = '<div class="toolbar">'
      + '<input class="inp" id="bp" type="month" value="' + esc(S.sub.bill.period) + '" style="min-width:130px">'
      + ['','0','1','2','3'].map((v,i) => '<button class="chip ' + (String(S.sub.bill.status)===v?'on':'') + '" data-act="billFilter" data-arg=\'{"status":"' + v + '"}\'>' + ['全部','未收','已收','逾期','已减免'][i] + '</button>').join('')
      + '<div class="sp"></div>'
      + '<input class="inp" id="bw" placeholder="账单号/房间/租客" value="' + esc(S.sub.bill.keyword) + '">'
      + '<button class="btn ghost" data-act="billExport" data-arg=\'{}\'>导出 CSV</button>'
      + '<button class="btn ghost" data-act="billManual" data-arg=\'{}\'>手工建账</button>'
      + '<button class="btn" data-act="billGenerate" data-arg=\'{}\'>生成本期租金账单</button></div>'
      + tableHTML(cols, d.list) + pagerHTML(d, 'billPage');
    $('#bp').onchange = e => { S.sub.bill.period = e.target.value; S.sub.bill.page = 1; VIEWS.bills(); };
    $('#bw').onkeydown = e => { if (e.key==='Enter'){ S.sub.bill.keyword = e.target.value.trim(); S.sub.bill.page=1; VIEWS.bills(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.billFilter = a => { S.sub.bill.status = a.status; S.sub.bill.page = 1; VIEWS.bills(); };
ACT.billPage = a => { S.sub.bill.page = a.page; VIEWS.bills(); };
ACT.billGenerate = async () => {
  if (!confirm('将为「' + S.sub.bill.period + '」所有在租合同生成租金账单，已存在的自动跳过。继续？')) return;
  try { const r = await POST('bill.generate', {period:S.sub.bill.period}); toast('生成 ' + r.created + ' 笔，跳过 ' + r.skipped + ' 笔','ok'); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
};
ACT.billPay = a => {
  openDlg({ title:'登记收款', body: formHTML([
    {k:'amount', label:'收款金额（元）', type:'number', step:'0.01', value:a.left, req:true},
    {k:'method', label:'收款方式', type:'select', value:1, options:[{v:1,t:'微信'},{v:2,t:'支付宝'},{v:3,t:'银行转账'},{v:4,t:'现金'}]},
    {k:'remark', label:'备注', value:'', full:true},
  ]) + '<div class="hint">应收欠款 ' + money(a.left) + ' 元；支持分次收款，收满自动结清。</div>', okText:'确认收款', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('bill.pay', Object.assign({id:a.id}, f)); toast('收款已登记','ok'); closeDlg(); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.billDiscount = a => {
  openDlg({ title:'账单减免', body: formHTML([
    {k:'amount', label:'减免后应收金额（元）', type:'number', step:'0.01', value:a.amount, req:true},
  ]) + '<div class="hint">原应收 ¥' + money(a.amount) + '。减免操作会写入操作日志，便于事后审计。</div>', okText:'确认减免', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('bill.discount', {id:a.id, amount:f.amount}); toast('已更新','ok'); closeDlg(); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.billPayments = async a => {
  const d = await GET('bill.payments', {id:a.id});
  const rows = d.list.map(p => '<div class="mini-item"><span class="nm">' + esc(p.paid_at) + ' · ' + ['','微信','支付宝','银行转账','现金'][p.method] + ' · ' + esc(p.operator) + '</span>'
    + '<span class="money">¥' + money(p.amount) + '</span><span class="pill n">' + esc(p.remark||'') + '</span></div>').join('') || '<div class="empty">暂无收款流水</div>';
  openDlg({ title:'收款流水 · ' + esc(a.no), hideOk:true, body: '<div class="mini-list">' + rows + '</div>' });
};
ACT.billDel = async a => {
  if (!confirm('删除该账单？')) return;
  try { await POST('bill.remove', {id:a.id}); toast('已删除','ok'); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
};
ACT.billExport = () => {
  window.open(CFG.api + '?r=report.exportBills&period=' + encodeURIComponent(S.sub.bill.period), '_blank');
};
ACT.billManual = async () => {
  const rooms = await GET('house.rooms', {size:100});
  openDlg({ title:'手工建账', body: formHTML([
    {k:'room_id', label:'房间', type:'select', options:rooms.list.map(r => ({v:r.id, t:r.building_name + ' ' + r.code})), value:rooms.list[0] && rooms.list[0].id, req:true},
    {k:'period', label:'账期', type:'month', value:S.sub.bill.period, req:true},
    {k:'type', label:'费用类型', type:'select', value:5, options:[{v:1,t:'租金'},{v:2,t:'水费'},{v:3,t:'电费'},{v:4,t:'物业费'},{v:5,t:'其他'}]},
    {k:'amount', label:'金额（元）', type:'number', step:'0.01', req:true},
    {k:'due_date', label:'应收日期', type:'date', value:today()},
    {k:'remark', label:'备注', value:'', full:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('bill.save', f); toast('账单已创建','ok'); closeDlg(); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
  }});
};

/* ---------- 抄表 ---------- */
VIEWS.meters = async () => {
  const box = $('#content'); S.sub.meter = Object.assign({building_id:'', period:curPeriod()}, S.sub.meter || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const [bs, d] = await Promise.all([GET('house.buildings'), GET('meter.roomMeters', S.sub.meter)]);
    const cols = [
      {t:'房间', f:r => '<b>' + esc(r.building_name) + ' ' + esc(r.code) + '</b>'},
      {t:'上月读数', f:r => '<span class="muted">水 ' + (r.last_water === null ? '—' : r.last_water) + ' / 电 ' + (r.last_elec === null ? '—' : r.last_elec) + '</span>'},
      {t:'本期起数（水）', w:'120px', f:r => '<input class="inp" style="min-width:80px;width:90px" data-ws="' + r.room_id + '" type="number" step="0.01" value="' + (r.water_start !== null ? r.water_start : (r.last_water || 0)) + '">'},
      {t:'本期止数（水）', w:'120px', f:r => '<input class="inp" style="min-width:80px;width:90px" data-we="' + r.room_id + '" type="number" step="0.01" value="' + (r.water_end !== null ? r.water_end : '') + '" placeholder="止数">'},
      {t:'本期起数（电）', w:'120px', f:r => '<input class="inp" style="min-width:80px;width:90px" data-es="' + r.room_id + '" type="number" step="0.01" value="' + (r.elec_start !== null ? r.elec_start : (r.last_elec || 0)) + '">'},
      {t:'本期止数（电）', w:'120px', f:r => '<input class="inp" style="min-width:80px;width:90px" data-ee="' + r.room_id + '" type="number" step="0.01" value="' + (r.elec_end !== null ? r.elec_end : '') + '" placeholder="止数">'},
      {t:'已算费用', f:r => r.meter_id ? '<span class="money">水 ' + money(r.water_fee) + ' / 电 ' + money(r.elec_fee) + '</span>' : '<span class="muted">未抄表</span>'},
      {t:'操作', w:'110px', f:r => '<button class="btn sm" data-act="meterSave" data-arg=\'{"room_id":' + r.room_id + ',"wp":' + r.water_price + ',"ep":' + r.elec_price + '}\'>保存</button>'}
    ];
    S.sub.meterRows = d.list;
    box.innerHTML = '<div class="toolbar"><select class="inp" id="mb"><option value="">全部楼栋</option>'
      + bs.list.map(b => '<option value="' + b.id + '"' + (String(S.sub.meter.building_id)===String(b.id)?' selected':'') + '>' + esc(b.name) + '</option>').join('')
      + '</select><input class="inp" id="mp" type="month" value="' + esc(S.sub.meter.period) + '" style="min-width:130px">'
      + '<span class="hint" style="margin:0">上月读数自动带入起数，填止数后保存即算费（可选同时出账）</span>'
      + '<div class="sp"></div><button class="btn" data-act="meterBatch" data-arg=\'{}\'>保存全部已填行并出账</button></div>'
      + tableHTML(cols, d.list, '本月没有已出租房间需要抄表');
    $('#mb').onchange = e => { S.sub.meter.building_id = e.target.value; VIEWS.meters(); };
    $('#mp').onchange = e => { S.sub.meter.period = e.target.value; VIEWS.meters(); };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
function readMeterRow(roomId, root){
  const g = k => root.querySelector('[data-' + k + '="' + roomId + '"]');
  const ws = g('ws'), we = g('we'), es = g('es'), ee = g('ee');
  if (!ws || !we || !es || !ee) return null;
  if (we.value === '' || ee.value === '') return null;
  return { water_start:Number(ws.value||0), water_end:Number(we.value), elec_start:Number(es.value||0), elec_end:Number(ee.value) };
}
ACT.meterSave = async a => {
  const row = readMeterRow(a.room_id, $('#content'));
  if (!row) return toast('请填写本期止数','err');
  try {
    const r = await POST('meter.save', Object.assign({room_id:a.room_id, period:S.sub.meter.period, water_price:a.wp, elec_price:a.ep, create_bill:0}, row));
    toast('已保存：水 ' + money(r.water_fee) + ' 元 / 电 ' + money(r.elec_fee) + ' 元','ok');
    VIEWS.meters();
  } catch(e) { toast(e.message,'err'); }
};
ACT.meterBatch = async () => {
  const rows = $$('#content [data-we]');
  const list = [];
  rows.forEach(el => {
    const id = Number(el.dataset.we);
    const r = readMeterRow(id, $('#content'));
    const row0 = (S.sub.meterRows || []).find(x => Number(x.room_id) === id) || {};
    if (r) list.push(Object.assign({room_id:id, period:S.sub.meter.period, create_bill:1, water_price:Number(row0.water_price||4.5), elec_price:Number(row0.elec_price||1.2)}, r));
  });
  if (!list.length) return toast('没有填写止数的行','err');
  if (!confirm('将保存 ' + list.length + ' 条抄表记录并生成水电账单，继续？')) return;
  let ok = 0, fail = 0;
  for (const item of list) {
    try { await POST('meter.save', item); ok++; } catch(e) { fail++; }
  }
  toast('成功 ' + ok + ' 条' + (fail ? '，失败 ' + fail + ' 条' : ''), fail ? 'err' : 'ok');
  VIEWS.meters();
};

/* ---------- 报修 ---------- */
VIEWS.repairs = async () => {
  const box = $('#content'); S.sub.repair = Object.assign({status:'', keyword:'', page:1}, S.sub.repair || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('repair.list', S.sub.repair);
    const st = s => ({0:'<span class="pill r">待处理</span>',1:'<span class="pill a">处理中</span>',2:'<span class="pill g">已完成</span>',3:'<span class="pill n">已关闭</span>'}[s] || '');
    const pr = p => ({1:'<span class="pill n">低</span>',2:'<span class="pill b">中</span>',3:'<span class="pill r">高</span>'}[p] || '');
    const cols = [
      {t:'编号', f:r => '<span class="mono">#' + r.id + '</span>'},
      {t:'房间', f:r => esc(r.building_name) + ' ' + esc(r.room_code) + '<div class="muted" style="font-size:11.5px">' + esc(r.tenant_name||'—') + '</div>'},
      {t:'类型', f:r => esc(r.type)},
      {t:'问题描述', f:r => '<div style="max-width:320px">' + esc(r.content) + '</div>'},
      {t:'优先级', f:r => pr(r.priority)},
      {t:'状态', f:r => st(r.status)},
      {t:'提交时间', f:r => '<span class="muted">' + esc(r.created_at) + '</span>'},
      {t:'操作', w:'170px', f:r => '<div class="op"><a data-act="repairDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a>'
        + (r.status !== 2 && r.status !== 3 ? '<a data-act="repairUpdate" data-arg=\'{"id":' + r.id + ',"status":' + (r.status+1) + ',"handler":"' + esc(r.handler||'') + '"}\'>设为' + (r.status===0?'处理中':'已完成') + '</a>' : '')
        + '<a data-act="repairEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a></div>'}
    ];
    box.innerHTML = '<div class="toolbar">'
      + ['','0','1','2','3'].map((v,i) => '<button class="chip ' + (String(S.sub.repair.status)===v?'on':'') + '" data-act="repairFilter" data-arg=\'{"status":"' + v + '"}\'>' + ['全部','待处理','处理中','已完成','已关闭'][i] + '</button>').join('')
      + '<div class="sp"></div><input class="inp" id="rw" placeholder="描述/房号/租客" value="' + esc(S.sub.repair.keyword) + '">'
      + '<button class="btn" data-act="repairNew" data-arg=\'{}\'>+ 新建报修</button></div>'
      + tableHTML(cols, d.list) + pagerHTML(d, 'repairPage');
    $('#rw').onkeydown = e => { if (e.key==='Enter'){ S.sub.repair.keyword = e.target.value.trim(); S.sub.repair.page=1; VIEWS.repairs(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.repairFilter = a => { S.sub.repair.status = a.status; S.sub.repair.page = 1; VIEWS.repairs(); };
ACT.repairPage = a => { S.sub.repair.page = a.page; VIEWS.repairs(); };
ACT.repairUpdate = async a => {
  try { await POST('repair.update', {id:a.id, status:a.status, handler:a.handler||''}); toast('状态已更新','ok'); VIEWS.repairs(); } catch(e) { toast(e.message,'err'); }
};
ACT.repairDetail = async a => {
  const d = await GET('repair.detail', {id:a.id});
  const p = d.repair;
  const imgs = (p.images||[]).map(u => '<a href="' + esc(u) + '" target="_blank"><img src="' + esc(u) + '" style="width:88px;height:88px;object-fit:cover;border-radius:8px;margin:4px 6px 0 0"></a>').join('') || '<span class="muted">无</span>';
  openDlg({ title:'报修工单 #' + p.id, hideOk:true, body: '<dl class="kv">'
    + '<dt>房间</dt><dd>' + esc(p.building_name) + ' ' + esc(p.room_code) + '</dd>'
    + '<dt>报修人</dt><dd>' + esc(p.tenant_name||'—') + ' ' + esc(p.tenant_phone||'') + '</dd>'
    + '<dt>类型 / 优先级</dt><dd>' + esc(p.type) + ' / ' + ['','低','中','高'][p.priority] + '</dd>'
    + '<dt>描述</dt><dd>' + esc(p.content) + '</dd>'
    + '<dt>状态</dt><dd>' + ['待处理','处理中','已完成','已关闭'][p.status] + '</dd>'
    + '<dt>处理人</dt><dd>' + esc(p.handler||'—') + '</dd>'
    + '<dt>提交 / 完成</dt><dd>' + esc(p.created_at) + ' / ' + esc(p.done_at||'—') + '</dd>'
    + '<dt>处理说明</dt><dd>' + esc(p.feedback||'—') + '</dd>'
    + '<dt>现场照片</dt><dd>' + imgs + '</dd></dl>'});
};
ACT.repairEdit = async a => {
  const d = await GET('repair.detail', {id:a.id});
  const p = d.repair;
  openDlg({ title:'处理工单 #' + p.id, body: formHTML([
    {k:'status', label:'状态', type:'select', value:p.status, options:[{v:0,t:'待处理'},{v:1,t:'处理中'},{v:2,t:'已完成'},{v:3,t:'已关闭'}]},
    {k:'handler', label:'处理人', value:p.handler||''},
    {k:'expect_at', label:'预计上门时间', value:p.expect_at?p.expect_at.replace(' ','T').slice(0,16):'', ph:'2026-11-26 10:00'},
    {k:'feedback', label:'处理说明 / 结果', type:'textarea', value:p.feedback||'', full:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (f.expect_at) f.expect_at = f.expect_at.replace('T',' ') + ':00';
    try { await POST('repair.update', Object.assign({id:a.id}, f)); toast('已保存','ok'); closeDlg(); VIEWS.repairs(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.repairNew = async () => {
  const [rooms, tenants] = await Promise.all([GET('house.rooms', {size:100}), GET('tenant.list', {size:100})]);
  openDlg({ title:'新建报修工单', body: formHTML([
    {k:'room_id', label:'房间', type:'select', options:rooms.list.map(r => ({v:r.id, t:r.building_name + ' ' + r.code})), value:rooms.list[0] && rooms.list[0].id, req:true},
    {k:'type', label:'问题类型', type:'select', value:'水电', options:[{v:'水电',t:'水电'},{v:'门窗',t:'门窗'},{v:'家电',t:'家电'},{v:'墙面',t:'墙面'},{v:'其他',t:'其他'}]},
    {k:'priority', label:'优先级', type:'select', value:2, options:[{v:1,t:'低'},{v:2,t:'中'},{v:3,t:'高'}]},
    {k:'content', label:'问题描述', type:'textarea', value:'', full:true, req:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.content) return toast('请填写问题描述','err');
    try { await POST('repair.create', f); toast('工单已创建','ok'); closeDlg(); VIEWS.repairs(); } catch(e) { toast(e.message,'err'); }
  }});
};

/* ---------- 公告 ---------- */
VIEWS.notices = async () => {
  const box = $('#content'); S.sub.notice = Object.assign({page:1}, S.sub.notice || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('notice.list', {page:S.sub.notice.page, size:20});
    const items = d.list.map(n => '<div class="card" style="margin-bottom:10px">'
      + '<div style="display:flex;align-items:center;gap:10px"><b>' + esc(n.title) + '</b>'
      + (n.status===1 ? '<span class="pill g">已发布</span>' : '<span class="pill n">草稿</span>')
      + '<span class="muted" style="font-size:12px">' + esc(n.publish_at || n.created_at) + ' · ' + esc(n.created_by) + '</span>'
      + '<span style="flex:1"></span><div class="op"><a data-act="noticeEdit" data-arg=\'{"id":' + n.id + '}\'>编辑</a><a class="del" data-act="noticeDel" data-arg=\'{"id":' + n.id + '}\'>删除</a></div></div>'
      + '<div class="muted" style="margin-top:8px;white-space:pre-wrap;font-size:12.5px;line-height:1.8">' + esc((n.content||'').slice(0,220)) + (n.content && n.content.length > 220 ? '…' : '') + '</div></div>').join('') || '<div class="empty">暂无公告</div>';
    box.innerHTML = '<div class="toolbar"><span class="hint" style="margin:0">公告发布后，租客在 H5「公告」页即时可见</span><div class="sp"></div>'
      + '<button class="btn" data-act="noticeEdit" data-arg=\'{}\'>+ 新建公告</button></div>' + items + pagerHTML(d, 'noticePage');
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.noticePage = a => { S.sub.notice.page = a.page; VIEWS.notices(); };
ACT.noticeEdit = async a => {
  let n = {title:'', content:'', status:1};
  if (a.id) { const d = await GET('notice.list', {page:1, size:100}); n = d.list.find(x => Number(x.id)===Number(a.id)) || n; }
  openDlg({ title:a.id?'编辑公告':'新建公告', body: formHTML([
    {k:'title', label:'标题', value:n.title, full:true, req:true},
    {k:'content', label:'正文', type:'textarea', value:n.content, full:true, rows:8},
    {k:'status', label:'发布状态', type:'select', value:n.status, options:[{v:1,t:'立即发布'},{v:0,t:'存为草稿'}]},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.title) return toast('请填写标题','err');
    try { await POST('notice.save', Object.assign({id:a.id||0}, f)); toast('已保存','ok'); closeDlg(); VIEWS.notices(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.noticeDel = async a => {
  if (!confirm('删除该公告？')) return;
  try { await POST('notice.delete', {id:a.id}); toast('已删除','ok'); VIEWS.notices(); } catch(e) { toast(e.message,'err'); }
};

/* ---------- 报表 ---------- */
VIEWS.reports = async () => {
  const box = $('#content');
  S.sub.report = Object.assign({tab:'income', months:6}, S.sub.report || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const tabs = '<div class="tabs">'
      + ['income','occupancy','arrears'].map(k => '<button class="' + (S.sub.report.tab===k?'on':'') + '" data-act="reportTab" data-arg=\'{"tab":"' + k + '"}\'>'
        + ({income:'收入统计', occupancy:'出租率', arrears:'欠费账龄'}[k]) + '</button>').join('')
      + '<div style="flex:1"></div><label class="hint" style="margin:0;align-self:center">统计近 '
      + '<select class="inp" id="rm" style="min-width:auto;padding:2px 4px"><option value="6">6</option><option value="12">12</option><option value="24">24</option></select> 个月</label></div>';

    if (S.sub.report.tab === 'income') {
      const d = await GET('report.income', {months:S.sub.report.months});
      const cols = [
        {t:'月份', k:'month'},
        {t:'应收合计', f:r => '<span class="money">¥' + money(r.should) + '</span>'},
        {t:'实收合计', f:r => '<span class="money">¥' + money(r.total) + '</span>'},
        {t:'其中租金', f:r => '¥' + money(r.rent)},
        {t:'其中水电', f:r => '¥' + money(r.utility)},
        {t:'其他', f:r => '¥' + money(r.other)},
        {t:'收缴率', f:r => Number(r.should) > 0 ? Math.round(Number(r.total)/Number(r.should)*100) + '%' : '—'}
      ];
      box.innerHTML = tabs + '<div class="card">' + tableHTML(cols, d.list) + '</div>';
    } else if (S.sub.report.tab === 'occupancy') {
      const d = await GET('report.occupancy');
      const cols = [
        {t:'楼栋', k:'name'},
        {t:'地址', k:'address'},
        {t:'房间数', k:'total'},
        {t:'已出租', k:'rented'},
        {t:'维修中', k:'repairing'},
        {t:'出租率', f:r => '<span class="pill ' + (r.rate >= 80 ? 'g' : (r.rate >= 50 ? 'a' : 'r')) + '">' + r.rate + '%</span>'},
        {t:'月租金总额', f:r => '¥' + money(r.monthly_rent)}
      ];
      box.innerHTML = tabs + '<div class="card">' + tableHTML(cols, d.list) + '</div>';
    } else {
      const d = await GET('report.arrears');
      const bcols = [{t:'账龄', k:'label'}, {t:'笔数', k:'count'}, {t:'金额', f:r => '<span class="money red">¥' + money(r.amount) + '</span>'}];
      const tcols = [
        {t:'租客', f:r => esc(r.name||'未关联合同')},
        {t:'房间', f:r => esc(r.building_name||'') + ' ' + esc(r.room_code||'')},
        {t:'欠费笔数', k:'bill_count'},
        {t:'欠费金额', f:r => '<span class="money red">¥' + money(r.debt) + '</span>'}
      ];
      box.innerHTML = tabs + '<div class="row2"><div class="card"><h3>账龄分布</h3>' + tableHTML(bcols, d.buckets) + '</div>'
        + '<div class="card"><h3>欠费 TOP10</h3>' + tableHTML(tcols, d.top) + '</div></div>';
    }
    $('#rm').value = S.sub.report.months;
    $('#rm').onchange = e => { S.sub.report.months = Number(e.target.value); VIEWS.reports(); };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.reportTab = a => { S.sub.report.tab = a.tab; VIEWS.reports(); };

/* ---------- 账号管理 ---------- */
VIEWS.sysUsers = async () => {
  const box = $('#content');
  const d = await GET('system.users', {page:1, size:50, keyword:S.sub.sysU || ''});
  const roles = {admin:'超级管理员', landlord:'房东/员工', tenant:'租客'};
  const cols = [
    {t:'登录名', f:r => '<b class="mono">' + esc(r.username) + '</b>'},
    {t:'姓名', f:r => esc(r.real_name||'—')},
    {t:'角色', f:r => '<span class="pill ' + (r.role==='admin'?'b':(r.role==='landlord'?'g':'n')) + '">' + roles[r.role] + '</span>'},
    {t:'手机号', f:r => esc(r.phone||'—')},
    {t:'邮箱', f:r => r.email ? esc(r.email) : '<span class="pill n">未绑定</span>'},
    {t:'状态', f:r => r.status===1 ? '<span class="pill g">启用</span>' : '<span class="pill n">停用</span>'},
    {t:'最后登录', f:r => '<span class="muted" style="font-size:12px">' + esc(r.last_login_at||'—') + '</span><div class="muted" style="font-size:11px">' + esc(r.last_login_ip||'') + '</div>'},
    {t:'操作', w:'150px', f:r => '<div class="op"><a data-act="userEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a><a class="del" data-act="userDel" data-arg=\'{"id":' + r.id + '}\'>删除</a></div>'}
  ];
  box.innerHTML = '<div class="toolbar"><input class="inp" id="uw" placeholder="登录名 / 姓名 / 邮箱" value="' + esc(S.sub.sysU||'') + '">'
    + '<span class="hint" style="margin:0">邮箱用于接收「忘记口令」验证码，点右侧「编辑」即可填写或更换</span><div class="sp"></div>'
    + '<button class="btn" data-act="userEdit" data-arg=\'{}\'>+ 新增账号</button></div>'
    + '<div class="hint" style="margin:0 0 10px">当前管理员邮箱：<b>' + esc((S.user&&S.user.email)||'未绑定') + '</b>　<a href="#" id="bindMailLink" style="color:#0d7a5f">绑定 / 换绑我的邮箱</a></div>'
    + tableHTML(cols, d.list, '暂无账号');
  setTimeout(() => { const l = $('#bindMailLink'); if (l) l.onclick = e => { e.preventDefault(); bindEmailDialog(false); }; }, 0);
  const uw = $('#uw');
  if (uw) uw.onkeydown = e => { if (e.key === 'Enter') { S.sub.sysU = e.target.value.trim(); VIEWS.sysUsers(); } };
};
ACT.userEdit = async a => {
  let u = {username:'', real_name:'', phone:'', email:'', role:'landlord', status:1, tenant_id:''};
  let tenants = {list:[]};
  if (a.id) { const d = await GET('system.users', {page:1, size:200}); u = d.list.find(x => Number(x.id)===Number(a.id)) || u; }
  tenants = await GET('tenant.list', {page:1, size:200});
  openDlg({ title:a.id?'编辑账号':'新增账号', body: formHTML([
    {k:'username', label:'登录名', value:u.username, req:true, ph:'3-20 位字母数字下划线'},
    {k:'real_name', label:'姓名', value:u.real_name},
    {k:'phone', label:'手机号', value:u.phone},
    {k:'email', label:'邮箱（收改密验证码）', value:u.email, ph:'如 name@qq.com'},
    {k:'role', label:'角色', type:'select', value:u.role, options:[{v:'admin',t:'超级管理员'},{v:'landlord',t:'房东/员工'},{v:'tenant',t:'租客（自助端）'}]},
    {k:'tenant_id', label:'绑定租客（仅租客角色）', type:'select', value:u.tenant_id||'', options:[{v:'',t:'不绑定'}].concat(tenants.list.map(t => ({v:t.id, t:t.name + ' ' + (t.phone||'')})))},
    {k:'status', label:'状态', type:'select', value:u.status, options:[{v:1,t:'启用'},{v:0,t:'停用'}]},
    {k:'password', label:a.id?'重置口令（留空不改）':'初始口令', value:'', full:true, ph:'8-20 位，至少三类字符'},
  ]) + '<div class="hint">口令要求：8-20 位，包含大写字母、小写字母、数字、特殊字符中的至少三类；90 天需更换一次。</div>', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('system.userSave', Object.assign({id:a.id||0}, f)); toast('已保存','ok'); closeDlg(); VIEWS.sysUsers(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.userDel = async a => {
  if (!confirm('删除该账号？该账号的在线会话会立即失效。')) return;
  try { await POST('system.userDelete', {id:a.id}); toast('已删除','ok'); VIEWS.sysUsers(); } catch(e) { toast(e.message,'err'); }
};

/* ---------- 审计日志 ---------- */
VIEWS.sysLogs = async () => {
  const box = $('#content');
  S.sub.log = Object.assign({tab:'op', keyword:'', page:1, date1:'', date2:''}, S.sub.log || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  const tabs = '<div class="tabs">'
    + ['op','login'].map(k => '<button class="' + (S.sub.log.tab===k?'on':'') + '" data-act="logTab" data-arg=\'{"tab":"' + k + '"}\'>' + ({op:'操作日志', login:'登录日志'}[k]) + '</button>').join('')
    + '<div style="flex:1"></div></div>';
  try {
    let list, cols;
    if (S.sub.log.tab === 'op') {
      const d = await GET('system.opLogs', S.sub.log);
      cols = [
        {t:'时间', f:r => '<span class="muted" style="font-size:12px">' + esc(r.created_at) + '</span>'},
        {t:'操作人', k:'username'},
        {t:'模块', f:r => '<span class="pill n">' + esc(r.module) + '</span>'},
        {t:'动作', k:'action'},
        {t:'对象', k:'target'},
        {t:'详情', f:r => '<div style="max-width:340px">' + esc(r.detail) + '</div>'},
        {t:'IP', k:'ip'}
      ];
      box.innerHTML = tabs + '<div class="toolbar"><input class="inp" type="date" id="ld1" value="' + S.sub.log.date1 + '"><input class="inp" type="date" id="ld2" value="' + S.sub.log.date2 + '">'
        + '<input class="inp" id="lkw" placeholder="操作人/模块/内容" value="' + esc(S.sub.log.keyword) + '"><button class="btn ghost" data-act="logSearch" data-arg=\'{}\'>查询</button>'
        + '<div class="sp"></div><span class="hint" style="margin:0">日志保留 ≥ 6 个月，禁止删除</span></div>'
        + tableHTML(cols, d.list) + pagerHTML(d, 'logPage');
    } else {
      const d = await GET('system.loginLogs', S.sub.log);
      cols = [
        {t:'时间', f:r => '<span class="muted" style="font-size:12px">' + esc(r.created_at) + '</span>'},
        {t:'账号', k:'username'},
        {t:'结果', f:r => r.result===1 ? '<span class="pill g">成功</span>' : '<span class="pill r">失败</span>'},
        {t:'说明', k:'message'},
        {t:'IP', k:'ip'},
        {t:'终端', f:r => '<div class="muted" style="max-width:360px;font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(r.user_agent) + '</div>'}
      ];
      box.innerHTML = tabs + '<div class="toolbar"><input class="inp" id="lkw" placeholder="账号或 IP" value="' + esc(S.sub.log.keyword) + '"><button class="btn ghost" data-act="logSearch" data-arg=\'{}\'>查询</button></div>'
        + tableHTML(cols, d.list) + pagerHTML(d, 'logPage');
    }
    $('#lkw').onkeydown = e => { if (e.key==='Enter') ACT.logSearch(); };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.logTab = a => { S.sub.log.tab = a.tab; S.sub.log.page = 1; VIEWS.sysLogs(); };
ACT.logSearch = () => {
  S.sub.log.keyword = ($('#lkw') ? $('#lkw').value.trim() : '');
  S.sub.log.date1 = $('#ld1') ? $('#ld1').value : S.sub.log.date1;
  S.sub.log.date2 = $('#ld2') ? $('#ld2').value : S.sub.log.date2;
  S.sub.log.page = 1; VIEWS.sysLogs();
};
ACT.logPage = a => { S.sub.log.page = a.page; VIEWS.sysLogs(); };

/* ---------- 在线会话 ---------- */
VIEWS.sysSessions = async () => {
  const box = $('#content');
  const d = await GET('system.sessions');
  const cols = [
    {t:'账号', f:r => '<b>' + esc(r.username) + '</b> <span class="muted">' + esc(r.real_name||'') + '</span>'},
    {t:'角色', f:r => esc({admin:'超级管理员',landlord:'房东',tenant:'租客'}[r.role]||r.role)},
    {t:'登录时间', f:r => '<span class="muted">' + esc(r.created_at) + '</span>'},
    {t:'最后活动', k:'last_active'},
    {t:'到期', k:'expires_at'},
    {t:'IP', k:'ip'},
    {t:'操作', w:'100px', f:r => '<a class="op" data-act="kick" data-arg=\'{"id":' + r.id + '}\' style="color:var(--red);cursor:pointer">强制下线</a>'}
  ];
  box.innerHTML = '<div class="hint" style="margin:0 0 12px">会话在 30 分钟无操作后自动失效；敏感操作后应立即核对在线终端。</div>'
    + tableHTML(cols, d.list, '当前没有在线会话');
};
ACT.kick = async a => {
  if (!confirm('强制该会话下线？')) return;
  try { await POST('system.kick', {id:a.id}); toast('已强制下线','ok'); VIEWS.sysSessions(); } catch(e) { toast(e.message,'err'); }
};

/* ---------- 系统参数 ---------- */
VIEWS.sysConfig = async () => {
  const box = $('#content');
  const d = await GET('system.config');
  const cols = [
    {t:'参数键', k:'k'},
    {t:'当前值', f:r => '<div style="max-width:480px">' + esc(r.v) + '</div>'},
    {t:'说明', k:'remark'},
    {t:'操作', w:'80px', f:r => '<a data-act="configEdit" data-arg=\'{"k":"' + esc(r.k) + '"}\'>编辑</a>'}
  ];
  box.innerHTML = '<div class="hint" style="margin:0 0 12px">这里只维护业务参数；口令策略、会话超时、锁定次数等在服务器配置文件 <b>api/inc/config.php</b> 中统一设置，改动后需重启 PHP-FPM。</div>'
    + tableHTML(cols, d.list, '暂无参数')
    + '<div class="toolbar" style="margin-top:14px"><div class="sp"></div><button class="btn ghost" data-act="configEdit" data-arg=\'{}\'>+ 新增参数</button></div>';
};
ACT.configEdit = async a => {
  openDlg({ title:'编辑参数', body: formHTML([
    {k:'k', label:'参数键', value:a.k||'', req:true, ph:'字母数字下划线'},
    {k:'v', label:'参数值', value:'', full:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('system.config', f); toast('已保存','ok'); closeDlg(); VIEWS.sysConfig(); } catch(e) { toast(e.message,'err'); }
  }});
};

/* ---------- 邮件设置（发件服务器 + 测试） ---------- */
VIEWS.sysMail = async () => {
  const box = $('#content');
  box.innerHTML = '<div class="empty">加载中…</div>';
  let d;
  try { d = await GET('system.mailConf'); } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; return; }
  const srcText = { env: '服务器环境变量 /etc/rental.env（优先级最高）', db: '数据库（本页保存）', none: '未配置' }[d.source] || d.source;
  const tip = d.source === 'none'
    ? '未配置时点「获取验证码」会直接失败；填好保存后立刻生效，不用重启服务。'
    : (d.source === 'env' ? '环境变量里已有配置，本页保存的值会被它覆盖；要改请编辑 /etc/rental.env 后重启 php8.4-fpm。' : '已配置，改密/找回口令的验证码可以正常外发。');
  box.innerHTML = '<div class="card" style="padding:14px 16px;margin-bottom:14px;font-size:13px;line-height:1.7">'
    + '<div><b>当前配置来源：</b>' + esc(srcText) + '</div>'
    + '<div class="muted">' + esc(tip) + '</div></div>'
    + '<div id="mailForm">' + formHTML([
        {k:'host', label:'邮件服务器地址', value:d.host, req:true, ph:'smtp.qq.com'},
        {k:'port', label:'端口', type:'number', value:d.port || 465, req:true},
        {k:'secure', label:'加密方式', type:'select', value:d.secure || 'ssl',
          options:[{v:'ssl',t:'SSL（465，推荐）'},{v:'tls',t:'STARTTLS（587）'},{v:'none',t:'不加密（25，不推荐）'}]},
        {k:'user', label:'发件账号（完整邮箱）', value:d.user, req:true, ph:'xxx@qq.com'},
        {k:'pass', label:'授权码 / 密码', value:'', ph: d.pass_set ? '已保存，留空表示不修改' : 'QQ/163 填授权码，不是登录密码'},
        {k:'from', label:'发件地址', value:d.from, ph:'留空则同发件账号'},
        {k:'from_name', label:'发件人名称', value:d.from_name || '房东租赁管理系统'},
      ]) + '</div>'
    + '<div class="toolbar" style="margin-top:16px">'
    + '<input class="inp" id="testTo" placeholder="测试收件邮箱（留空发给当前管理员）" style="max-width:300px">'
    + '<button class="btn ghost" id="btnTest">发送测试邮件</button>'
    + '<div class="sp"></div><button class="btn" id="btnSaveMail">保存配置</button></div>'
    + '<div class="hint">常见参数：QQ 邮箱 smtp.qq.com:465/SSL；163 邮箱 smtp.163.com:465/SSL；企业邮箱按管理员给的地址。授权码在邮箱网页版「设置 → 账户 → POP3/SMTP 服务」里生成。</div>';
  $('#btnSaveMail').onclick = async () => {
    const f = readForm($('#mailForm'));
    try { await POST('system.mailSave', f); toast('已保存','ok'); VIEWS.sysMail(); } catch(e) { toast(e.message,'err'); }
  };
  $('#btnTest').onclick = async () => {
    const btn = $('#btnTest'); btn.disabled = true; btn.textContent = '发送中…';
    try {
      const r = await POST('system.mailTest', { email: $('#testTo').value.trim() });
      toast('测试邮件已发送至 ' + r.to, 'ok');
    } catch(e) { toast(e.message,'err'); }
    finally { btn.disabled = false; btn.textContent = '发送测试邮件'; }
  };
};

/* ---------- 账号菜单 ---------- */
$('#userChip').onclick = () => {
  const u = S.user || {};
  openDlg({ title:'账号信息', hideOk:true, body: '<dl class="kv">'
    + '<dt>登录名</dt><dd>' + esc(u.username) + '</dd>'
    + '<dt>姓名</dt><dd>' + esc(u.real_name||'—') + '</dd>'
    + '<dt>角色</dt><dd>' + esc({admin:'超级管理员',landlord:'房东/员工',tenant:'租客'}[u.role]||'') + '</dd>'
    + '<dt>手机号</dt><dd>' + esc(u.phone||'—') + '</dd>'
    + '<dt>绑定邮箱</dt><dd>' + esc(u.email||'未绑定') + '</dd></dl>'
    + '<div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">'
    + '<button class="btn soft" id="btnPwd" style="flex:1;justify-content:center">邮箱验证码改密</button>'
    + '<button class="btn ghost" id="btnBind" style="flex:1;justify-content:center">绑定 / 换绑邮箱</button>'
    + '<button class="btn danger" id="btnLogout" style="flex:1;justify-content:center">退出登录</button></div>' });
  setTimeout(() => {
    $('#btnPwd').onclick = pwdDialog;
    $('#btnBind').onclick = () => bindEmailDialog(false);
    $('#btnLogout').onclick = doLogout;
  }, 0);
};

/* 改密：主路径是邮箱验证码；没绑邮箱先引导绑定 */
function pwdDialog(){
  const u = S.user || {};
  if (!u.email) { bindEmailDialog(true); return; }
  openDlg({ title:'修改口令（邮箱验证码）', okText:'确认修改', body:
    '<div class="hint" style="margin:0 0 12px">验证码会发送到你绑定的邮箱 <b>' + esc(u.email) + '</b></div>'
    + '<div class="form-grid">'
    + '<div class="fi full"><span>邮箱验证码<i>*</i></span><div style="display:flex;gap:8px">'
    + '<input id="pwCode" autocomplete="one-time-code" placeholder="6 位数字" style="flex:1;border:1px solid var(--line);border-radius:9px;padding:8px 10px">'
    + '<button class="btn ghost" id="pwSend" style="white-space:nowrap">获取验证码</button></div></div>'
    + '<label class="fi full"><span>新口令<i>*</i></span><input id="pwNew" type="password" placeholder="8-20 位，至少三类字符"></label>'
    + '</div>'
    + '<div class="hint">改密成功后所有终端会话失效；<a href="#" id="lnkOldPwd" style="color:#0d7a5f">改用原口令修改</a></div>',
    onOk: async () => {
      const code = $('#pwCode').value.trim(), np = $('#pwNew').value;
      if (!code || !np) { toast('请填写验证码和新口令','err'); return; }
      try {
        await POST('auth.code_change_pwd', { code, new_password: np });
        toast('口令已修改，请重新登录','ok');
        closeDlg(); setTimeout(sessionLost, 400);
      } catch(e) { toast(e.message,'err'); }
    }});
  setTimeout(() => {
    bindCodeBtn($('#pwSend'), () => POST('auth.code_send', {}));
    $('#lnkOldPwd').onclick = e => { e.preventDefault(); pwdDialogOld(); };
  }, 0);
}
function pwdDialogOld(){
  openDlg({ title:'修改口令（原口令方式）', okText:'确认修改', body: formHTML([
    {k:'old_password', label:'原口令', type:'password', req:true, full:true},
    {k:'new_password', label:'新口令', type:'password', req:true, full:true, ph:'8-20 位，至少三类字符'},
  ]) + '<div class="hint">修改成功后，其它终端的会话会立即失效。</div>', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { const r = await POST('auth.change_pwd', f); S.csrf = r.csrf; toast('口令已修改','ok'); closeDlg(); }
    catch(e) { toast(e.message,'err'); }
  }});
}
/* 绑定 / 换绑邮箱（发码 + 校验） */
function bindEmailDialog(force){
  openDlg({ title:'绑定邮箱', okText:'确认绑定', body:
    '<div class="form-grid">'
    + '<label class="fi full"><span>邮箱地址<i>*</i></span><div style="display:flex;gap:8px">'
    + '<input id="bdMail" type="email" placeholder="you@example.com" style="flex:1;border:1px solid var(--line);border-radius:9px;padding:8px 10px">'
    + '<button class="btn ghost" id="bdSend" style="white-space:nowrap">发送验证码</button></div></label>'
    + '<label class="fi full"><span>验证码<i>*</i></span><input id="bdCode" placeholder="6 位数字" style="border:1px solid var(--line);border-radius:9px;padding:8px 10px;width:100%"></label>'
    + '</div>'
    + (force ? '<div class="hint" style="color:#b4543a">改密必须先绑定邮箱。</div>' : ''),
    onOk: async () => {
      const email = $('#bdMail').value.trim(), code = $('#bdCode').value.trim();
      if (!email || !code) { toast('请填写邮箱和验证码','err'); return; }
      try {
        const d = await POST('auth.bind_apply', { email, code });
        toast('邮箱已绑定：' + d.email,'ok');
        if (S.user) S.user.email = d.email;
        closeDlg();
      } catch(e) { toast(e.message,'err'); }
    }});
  setTimeout(() => bindCodeBtn($('#bdSend'), () => POST('auth.bind_send', { email: $('#bdMail').value.trim() })), 0);
}
/* 登录页：忘记口令 → 邮箱验证码重置 */
function forgotDialog(){
  const preUser = $('#lgUser').value.trim();
  openDlg({ title:'邮箱验证码重置口令', okText:'重置口令', body:
    '<div class="form-grid">'
    + '<label class="fi full"><span>登录名<i>*</i></span><input id="fgUser" value="' + esc(preUser) + '" placeholder="账号" style="border:1px solid var(--line);border-radius:9px;padding:8px 10px;width:100%"></label>'
    + '<div class="fi full"><span>邮箱验证码<i>*</i></span><div style="display:flex;gap:8px">'
    + '<input id="fgCode" placeholder="6 位数字" style="flex:1;border:1px solid var(--line);border-radius:9px;padding:8px 10px">'
    + '<button class="btn ghost" id="fgSend" style="white-space:nowrap">获取验证码</button></div></div>'
    + '<label class="fi full"><span>新口令<i>*</i></span><input id="fgNew" type="password" placeholder="8-20 位，至少三类字符" style="border:1px solid var(--line);border-radius:9px;padding:8px 10px;width:100%"></label>'
    + '</div><div class="hint">验证码发送到账号已绑定的邮箱；未绑定邮箱请联系管理员。</div>',
    onOk: async () => {
      const username = $('#fgUser').value.trim(), code = $('#fgCode').value.trim(), np = $('#fgNew').value;
      if (!username || !code || !np) { toast('请填写完整','err'); return; }
      try {
        await POST('auth.reset_apply', { username, code, new_password: np });
        toast('口令已重置，请用新口令登录','ok');
        $('#lgUser').value = username; $('#lgPwd').value = '';
        closeDlg(); $('#lgPwd').focus();
      } catch(e) { toast(e.message,'err'); }
    }});
  setTimeout(() => bindCodeBtn($('#fgSend'), () => POST('auth.reset_send', { username: $('#fgUser').value.trim() })), 0);
}
$('#lnkForgot').onclick = e => { e.preventDefault(); forgotDialog(); };
async function doLogout(){
  try { await POST('auth.logout', {}); } catch(e) {}
  closeDlg(); sessionLost(); $('#lgErr').textContent = '';
}

/* =========================================================
   登录
   ========================================================= */
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#lgErr'); err.textContent = '';
  const username = $('#lgUser').value.trim();
  const password = $('#lgPwd').value;
  if (!username || !password) { err.textContent = '请输入登录名和口令'; return; }
  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true; btn.textContent = '登录中…';
  try {
    const d = await POST('auth.login', { username, password });
    S.user = d.user; S.csrf = d.csrf;
    startApp();
  } catch(ex) {
    err.textContent = ex.message;
  } finally {
    btn.disabled = false; btn.textContent = '登 录';
  }
});

function startApp(){
  if (S.user.role === 'tenant') {
    toast('租客账号请使用手机端 H5 登录（/index.html）','err');
    doLogout();
    return;
  }
  $('#loginPage').style.display = 'none';
  $('#app').classList.add('on');
  const u = S.user;
  $('#userAv').textContent = (u.real_name || u.username || '?').slice(0,1);
  $('#userName').textContent = u.real_name || u.username;
  $('#userRole').textContent = {admin:'超级管理员',landlord:'房东',tenant:'租客'}[u.role] || u.role;
  renderNav();
  go(S.user.role === 'tenant' ? 'dashboard' : 'dashboard');
  if (u.need_pwd_rotate) {
    setTimeout(() => toast('口令已超过 90 天未更换，请尽快修改','err'), 1200);
  }
}
$('#btnRefresh').onclick = () => go(S.view);

/* 自动恢复登录态 */
(async function boot(){
  try {
    const d = await GET('auth.me');
    S.user = d.user; S.csrf = d.csrf;
    startApp();
  } catch(e) {
    /* 未登录，停留在登录页 */
  }
  $('#lgUser').focus();
})();
