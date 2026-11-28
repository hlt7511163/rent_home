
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

/* ---------- 图片 / 附件上传（服务端统一压缩 85%） ---------- */
const MED = {};
function parseMedia(v){
  if (!v) return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch(e) { return []; }
}
async function uploadMedia(kind, file){
  const fd = new FormData(); fd.append('file', file);
  const res = await fetch(CFG.api + 'upload.php?r=' + kind, {
    method:'POST', body:fd, credentials:'same-origin', headers:{ 'X-CSRF-Token': S.csrf }
  });
  const txt = await res.text();
  let d;
  try { d = JSON.parse(txt); } catch(e) { throw new Error('上传失败：服务器返回异常（HTTP ' + res.status + '）'); }
  if (d.code === 2001) { sessionLost(); throw new Error('登录已失效'); }
  if (d.code !== 0) throw new Error(d.msg || '上传失败');
  return d.data;
}
function mediaHTML(key, photos, files, title){
  MED[key] = { photos: parseMedia(photos).slice(), files: parseMedia(files).slice() };
  return '<div class="fi full"><span>' + esc(title || '照片 与 附件') + '</span>'
    + '<div id="medBox_' + key + '" style="border:1px dashed var(--line);border-radius:10px;padding:10px;background:#fbfcfc"></div>'
    + '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">'
    + '<button type="button" class="btn ghost" data-med="img" data-key="' + key + '">＋ 上传图片（自动压缩 85%）</button>'
    + '<button type="button" class="btn ghost" data-med="file" data-key="' + key + '">＋ 上传附件</button>'
    + '<span class="hint" style="margin:0;align-self:center">图片单张≤8MB，长边超 1920 自动缩小；附件≤20MB（pdf/doc/xls/zip）</span>'
    + '</div>'
    + '<input type="file" accept="image/*" multiple hidden id="inp_' + key + '_img">'
    + '<input type="file" multiple hidden id="inp_' + key + '_file">'
    + '</div>';
}
function paintMedia(key){
  const box = $('#medBox_' + key);
  if (!box || !MED[key]) return;
  const st = MED[key];
  const imgs = st.photos.map((p,i) => '<div style="position:relative;display:inline-block;margin:0 8px 8px 0">'
      + '<img src="' + esc(p.url) + '" style="width:88px;height:66px;object-fit:cover;border-radius:8px;border:1px solid var(--line)">'
      + '<a data-meddel="img" data-key="' + key + '" data-i="' + i + '" style="position:absolute;right:-6px;top:-6px;width:18px;height:18px;line-height:17px;text-align:center;'
      + 'background:#8d1c13;color:#fff;border-radius:50%;font-size:11px;cursor:pointer">×</a></div>').join('');
  const fls = st.files.map((f,i) => '<div style="font-size:12.5px;margin:2px 0"><a href="' + esc(f.url) + '" target="_blank">' + esc(f.name || '附件' + (i+1)) + '</a>'
      + ' <a data-meddel="file" data-key="' + key + '" data-i="' + i + '" style="color:#8d1c13;cursor:pointer">删除</a></div>').join('');
  box.innerHTML = (imgs || '<div class="muted" style="font-size:12px">还没有图片</div>')
    + (fls ? '<div style="margin-top:8px;border-top:1px dashed var(--line);padding-top:8px">' + fls + '</div>' : '');
}
function initMedia(key){
  const st = MED[key];
  if (!st) return;
  paintMedia(key);
  const iImg = $('#inp_' + key + '_img');
  const iFile = $('#inp_' + key + '_file');
  $$('[data-med="img"][data-key="' + key + '"]').forEach(b => b.onclick = () => iImg.click());
  $$('[data-med="file"][data-key="' + key + '"]').forEach(b => b.onclick = () => iFile.click());
  iImg.onchange = async () => {
    for (const f of Array.from(iImg.files || [])) {
      try { const d = await uploadMedia('image', f); st.photos.push({url:d.url, name:f.name}); paintMedia(key); }
      catch(e) { toast(e.message, 'err'); }
    }
    iImg.value = '';
  };
  iFile.onchange = async () => {
    for (const f of Array.from(iFile.files || [])) {
      try { const d = await uploadMedia('file', f); st.files.push({url:d.url, name:d.name || f.name}); paintMedia(key); }
      catch(e) { toast(e.message, 'err'); }
    }
    iFile.value = '';
  };
  const box = $('#medBox_' + key);
  box.onclick = e => {
    const a = e.target.closest('[data-meddel]');
    if (!a) return;
    const arr = a.dataset.meddel === 'img' ? st.photos : st.files;
    arr.splice(Number(a.dataset.i), 1);
    paintMedia(key);
  };
}

function sessionLost(){
  S.user = null; S.csrf = '';
  $('#app').classList.remove('on');
  $('#loginPage').style.display = 'flex';
  toast('登录状态已失效，请重新登录', 'err');
}

/* ---------- 批量导入（CSV，前端解析 → 后端逐行校验） ---------- */
function parseCSV(text){
  text = String(text || '').replace(/^\uFEFF/, '');
  // 自动识别分隔符：逗号 / 制表符 / 分号（Excel 各区域版本会自动选一种）
  const firstLine = text.split('\n')[0] || '';
  const delim = [',', '\t', ';'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0] || ',';
  const rows = []; let cur = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i+1] === '"') { f += '"'; i++; } else { q = false; } }
      else { f += ch; }
    } else {
      if (ch === '"') q = true;
      else if (ch === delim) { cur.push(f); f = ''; }
      else if (ch === '\n') { cur.push(f); rows.push(cur); cur = []; f = ''; }
      else if (ch !== '\r') f += ch;
    }
  }
  if (f !== '' || cur.length) { cur.push(f); rows.push(cur); }
  if (!rows.length) return { head:[], rows:[] };
  const norm = s => String(s || '').replace(/\uFEFF/g, '').replace(/\u3000/g, '').replace(/[\s"']/g, '').trim();
  let head = rows.shift().map(norm);
  // 表头行前面可能有空行/标题行，往后找第一行含「楼栋或房号」的作为表头
  while (rows.length && !head.some(h => h === '楼栋' || h === '楼栋名称' || h === '房号' || h === '房间号' || h === '姓名')) {
    head = rows.shift().map(norm);
  }
  const body = rows.filter(r => r.some(x => (x||'').trim() !== ''));
  const HEAD_WORDS = ['楼栋','楼栋名称','楼号','房号','房间号','姓名','租客姓名','合同号','账期','费用类型'];
  const headerLike = head.some(h => HEAD_WORDS.indexOf(h) >= 0);
  return { head, rows: body, headerLike };
}

/** 读 CSV 文件：UTF-8 / UTF-16 / GBK 全部自动识别（Excel 默认「CSV(逗号分隔)」就是 GBK） */
async function readCSVText(file){
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  // UTF-16 LE BOM：Excel「Unicode 文本」另存时会这样
  if (bytes.length > 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
    return { text: new TextDecoder('utf-16le').decode(buf), enc:'UTF-16' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal:true }).decode(buf), enc:'UTF-8' };
  } catch(e) {
    try { return { text: new TextDecoder('gbk').decode(buf), enc:'GBK' }; }
    catch(e2) { return { text: new TextDecoder('utf-8').decode(buf), enc:'UTF-8(宽松)' }; }
  }
}

/** 表头别名：用户手写的列名也能认（楼栋名称、租金、月租…） */
const HEAD_ALIAS = {
  '楼栋':['楼栋','楼栋名称','楼号','楼宇','building'],
  '房号':['房号','房间号','室号','room','房屋号'],
  '户型':['户型','房型','layout'],
  '面积':['面积','建筑面积','area'],
  '月租金':['月租金','租金','月租','房租','rent'],
  '押金':['押金','保证金','deposit'],
  '水费单价':['水费单价','水价','水费','water_price'],
  '电费单价':['电费单价','电价','电费','elec_price'],
  '水表编号':['水表编号','水表号','水表','water_no'],
  '电表编号':['电表编号','电表号','电表','elec_no'],
  '备注':['备注','说明','remark'],
  '姓名':['姓名','租客姓名','name'],
  '手机号':['手机号','手机','电话','联系电话','phone'],
  '性别':['性别','gender'],
  '身份证号':['身份证号','身份证','证件号','id_card'],
  '紧急联系人':['紧急联系人','紧急联络人','emergency_name'],
  '紧急联系电话':['紧急联系电话','紧急电话','emergency_phone'],
  '租客手机号':['租客手机号','租客电话','tenant_phone'],
  '租客姓名':['租客姓名','tenant_name'],
  '起租日期':['起租日期','开始日期','起租日','start_date'],
  '到期日期':['到期日期','结束日期','到期日','end_date'],
  '签订日期':['签订日期','签约日期','sign_date'],
  '付款周期(月)':['付款周期','付款周期(月)','pay_cycle'],
  '合同号(留空自动生成)':['合同号','合同编号','contract_no'],
  '账期':['账期','账期(YYYY-MM)','period','月份'],
  '费用类型':['费用类型','类型','type'],
  '金额':['金额','应收金额','amount'],
  '应收日期':['应收日期','到期日','due_date']
};
function headIndex(head, title){
  const n = s => String(s || '').replace(/[\s"']/g, '');
  const keys = (HEAD_ALIAS[title] || [title]).map(n);
  for (const k of keys) {
    const i = head.findIndex(h => h === k);
    if (i >= 0) return i;
  }
  for (const k of keys) {
    const i = head.findIndex(h => h.indexOf(k) >= 0 || k.indexOf(h) >= 0);
    if (i >= 0) return i;
  }
  return -1;
}
function openImport(cfg){
  // cfg: {title, route, cols:[{k,t,sample,req}], tips, after}
  const csv = '\uFEFF' + cfg.cols.map(c => c.t).join(',') + '\n' + cfg.cols.map(c => c.sample || '') .join(',');
  openDlg({ title: cfg.title, wide:true, hideOk:true,
    body: '<div class="banner" style="background:#eef7f4;color:#0d5c4c">' + cfg.tips
        + '<br>表头行必须保留（模板里的列名不要删改，认「楼栋名称/租金」等常见别名；UTF-8 或 Excel 默认 GBK 都能读）。单次最多 500 行，重复的行会被跳过并列出原因。'
        + '<div style="margin-top:6px;font-size:12px;color:#5d7a72">导入组件 v3（2026-11-26）</div></div>'
      + '<div style="display:flex;gap:10px;margin-bottom:12px"><button class="btn ghost" id="btnTplDl">下载 CSV 模板</button>'
      + '<input type="file" id="impFile" accept=".csv,text/csv" style="flex:1;border:1px dashed var(--line);border-radius:9px;padding:9px 10px;background:#fbfcfc"></div>'
      + '<div id="impResult"></div>' });
  $('#btnTplDl').onclick = () => {
    const blob = new Blob([csv], { type:'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = cfg.title + '.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  $('#impFile').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    const dec = await readCSVText(file);
    const p = parseCSV(dec.text);
    const need = cfg.cols.filter(c => c.req).map(c => c.t);
    const miss = need.filter(t => headIndex(p.head, t) < 0);
    if (!p.headerLike) {
      $('#impResult').innerHTML = '<div style="background:#fdecea;color:#8d1c13;border-radius:9px;padding:10px 12px;margin-bottom:10px">'
        + '第一行不像表头（像是直接放了数据）。表头行要保留：楼栋、房号、月租金…，数据从第二行开始。'
        + '<br><span style="font-size:12px">文件按 ' + esc(dec.enc) + ' 读取；读到的第一行：' + esc(p.head.join(' | ') || '（空）')
        + '<br>用「下载 CSV 模板」最稳：模板第一行是表头，第二行是示例，把示例行删掉后从第三行开始填。'
        + '<br>若页面上看不到「导入组件 v3」这几个字，说明浏览器还在用旧页面，按 Ctrl+F5 强制刷新。</span></div>';
      return;
    }
    if (!p.rows.length) { $('#impResult').innerHTML = '<div class="empty">文件里只有表头，没有数据行</div>'; return; }
    if (miss.length) {
      $('#impResult').innerHTML = '<div style="background:#fdecea;color:#8d1c13;border-radius:9px;padding:10px 12px;margin-bottom:10px">'
        + '缺少必需列：' + esc(miss.join('、'))
        + '<br><span style="font-size:12px">文件按 ' + esc(dec.enc) + ' 读取；读到的表头：' + esc(p.head.join(' | '))
        + '<br>列名可用别名（楼栋名称/租金/水价…）；也可直接用「下载 CSV 模板」。'
        + '<br>若表头明明有却仍报缺列，按 Ctrl+F5 强制刷新后台页面。</span></div>';
      return;
    }
    const NUMK = ['rent','deposit','area','water_price','elec_price','amount'];
    const rows = p.rows.map(r => {
      const o = {};
      cfg.cols.forEach(c => {
        const i = headIndex(p.head, c.t);
        let v = i >= 0 ? String(r[i] || '').trim() : '';
        if (NUMK.indexOf(c.k) >= 0) v = v.replace(/[￥¥,，\s]/g, '');   // “¥3,200” 这种也能认
        o[c.k] = v;
      });
      return o;
    });
    $('#impResult').innerHTML = '<div class="empty">正在导入 ' + rows.length + ' 行…</div>';
    try {
      const res = await POST(cfg.route, { rows });
      let html = '<div class="card" style="padding:10px 12px;margin-bottom:10px">成功 <b style="color:#12695a">' + res.ok + '</b> 行，失败 <b style="color:#8d1c13">' + res.fail.length + '</b> 行（共 ' + res.total + ' 行）</div>';
      if (res.fail.length) {
        html += '<div class="mini-list" style="max-height:260px;overflow:auto">' + res.fail.map(f =>
          '<div class="mini-item"><span class="nm">第 ' + f.row + ' 行</span><span style="color:#8d1c13;font-size:12.5px">' + esc(f.msg) + '</span></div>').join('') + '</div>';
      }
      $('#impResult').innerHTML = html;
      if (res.ok > 0) { setTimeout(() => { closeDlg(); if (cfg.after) cfg.after(); }, 900); }
    } catch(err) { $('#impResult').innerHTML = '<div class="empty">' + esc(err.message) + '</div>'; }
  };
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
    ['contractTpl','合同模板','📝'],
    ['recycle','回收站','🗑'],
  ]},
];
const TITLES = { dashboard:'工作台', houses:'房源管理', tenants:'租客档案', contracts:'租赁合同',
  bills:'账单与收款', meters:'水电抄表', reports:'经营报表', repairs:'报修工单', notices:'通知公告',
  sysUsers:'账号管理', sysLogs:'审计日志', sysSessions:'在线会话', sysConfig:'系统参数', sysMail:'邮件设置',
  contractTpl:'合同模板', recycle:'回收站' };
const CRUMBS = { dashboard:'总览', houses:'楼栋 / 房间', tenants:'租客信息', contracts:'签订 / 续租 / 终止',
  bills:'应收 / 实收 / 催缴', meters:'读数 / 自动算费', reports:'收入 / 出租率 / 欠费', repairs:'派单 / 处理',
  notices:'租客端可见', sysUsers:'角色与权限', sysLogs:'操作 / 登录留痕', sysSessions:'强制下线', sysConfig:'业务参数',
  sysMail:'发件服务器（改密验证码）', contractTpl:'甲方信息 / 条款 / 占位符', recycle:'误删可恢复' };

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
      + '<div class="card" style="grid-column:1/-1"><h3>新租客入住流程 <span class="tag-mini">按顺序做，系统会自动串起来</span></h3>'
        + '<div style="display:flex;gap:10px;flex-wrap:wrap">'
          + flowStep(1, '先有房源', '建楼栋 → 加房间 → 填租金/押金', 'houses', '去房源')
          + flowStep(2, '租客注册/建档', '租客在 H5 自助注册，或你在这里录入', 'tenants', '去租客档案')
          + flowStep(3, '选房 + 签合同', '在租客详情点「为TA选房并签合同」，选房间、填租期租金', 'contracts', '去合同')
          + flowStep(4, '打印合同签字', '合同详情点「打印合同」→ 打印纸质件 → 双方签字', '', '')
          + flowStep(5, '签字件回传', '手机拍签字页 → 合同详情「签字件」上传（可删可换）', '', '')
        + '</div></div>'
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
function flowStep(n, title, desc, view, btn){
  return '<div style="flex:1;min-width:170px;border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:#fbfcfc">'
    + '<div style="display:flex;align-items:center;gap:8px"><span style="width:20px;height:20px;border-radius:50%;background:var(--brand);color:#fff;font-size:12px;display:inline-flex;align-items:center;justify-content:center">' + n + '</span>'
    + '<b style="font-size:13px">' + esc(title) + '</b></div>'
    + '<div style="font-size:12px;color:var(--ink-3);margin:6px 0 8px;line-height:1.5">' + esc(desc) + '</div>'
    + (btn ? '<a data-act="goto" data-arg=\'{"v":"' + view + '"}\' style="font-size:12px;color:#0d7a5f">' + esc(btn) + ' →</a>' : '<span style="font-size:12px;color:#9aa8a4">在合同详情里操作</span>')
    + '</div>';
}
ACT.goto = a => go(a.v);

/* ---------- 房源 ---------- */
const FURN_LIST = ['床','床垫','衣柜','空调','洗衣机','冰箱','热水器','电视','沙发','茶几','餐桌椅','书桌','宽带','油烟机','燃气灶','晾衣架'];
function parseFurn(v){
  if (!v) return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch(e) { return []; }
}
function furnitureHTML(v){
  const sel = parseFurn(v);
  return '<div class="fi full"><span>房间家具 / 设施 <i style="font-weight:400;color:var(--ink-3)">（点选，房源卡片会显示）</i></span>'
    + '<div id="furnBox" style="display:flex;gap:6px;flex-wrap:wrap;border:1px solid var(--line);border-radius:9px;padding:10px;background:#fff">'
    + FURN_LIST.map(n => '<button type="button" class="chip ' + (sel.indexOf(n) >= 0 ? 'on' : '') + '" data-furn="' + n + '">' + n + '</button>').join('')
    + '</div>'
    + '<div style="display:flex;gap:8px;margin-top:8px"><input class="inp" id="furnCustom" placeholder="其他家具/设施，回车添加" style="max-width:260px">'
    + '<span class="hint" style="margin:0;align-self:center">已选 <b id="furnCnt">0</b> 项</span></div>'
    + '</div>';
}
function initFurniture(){
  const box = $('#furnBox');
  if (!box) return;
  const cnt = () => { const el = $('#furnCnt'); if (el) el.textContent = $$('#furnBox .chip.on').length; };
  $$('#furnBox .chip').forEach(b => b.onclick = () => { b.classList.toggle('on'); cnt(); });
  const inp = $('#furnCustom');
  if (inp) inp.onkeydown = e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const v = inp.value.trim();
    if (!v) return;
    if ($$('#furnBox .chip').some(b => b.dataset.furn === v)) { inp.value = ''; return; }
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip on'; b.dataset.furn = v; b.textContent = v;
    b.onclick = () => { b.classList.toggle('on'); cnt(); };
    box.appendChild(b);
    inp.value = ''; cnt();
  };
  cnt();
}
function readFurniture(){
  return $$('#furnBox .chip.on').map(b => b.dataset.furn).filter(Boolean);
}
function furnTags(v, max){
  const a = parseFurn(v);
  if (!a.length) return '<span class="muted" style="font-size:12px">—</span>';
  const m = max || 6;
  return a.slice(0, m).map(n => '<span class="pill n" style="font-size:11px;padding:1px 7px">' + esc(n) + '</span>').join(' ')
    + (a.length > m ? ' <span class="muted" style="font-size:11px">+' + (a.length - m) + '</span>' : '');
}
function contractPics(r){
  const cs = r.contracts || [];
  const ordered = cs.slice().sort((a,b) => (Number(a.status)===1?0:1) - (Number(b.status)===1?0:1));
  const out = [];
  ordered.forEach(c => {
    const p = parseMedia(c.photos);
    if (p.length) out.push.apply(out, p);
    else out.push.apply(out, parseMedia(c.sign_photos));
  });
  return out;
}
function thumbCell(list){
  if (!list.length) return '<span class="muted" style="font-size:12px">—</span>';
  const url = list[0].url;
  return '<span class="thumb" data-prev="' + esc(url) + '">'
    + '<img src="' + esc(url) + '" alt="" loading="lazy">'
    + (list.length > 1 ? '<i>+' + (list.length - 1) + '</i>' : '')
    + '</span>';
}
function initImgPrev(){
  let pv = $('#imgPrev');
  if (!pv) {
    pv = document.createElement('div');
    pv.id = 'imgPrev';
    pv.style.cssText = 'position:fixed;z-index:3000;display:none;pointer-events:none;border-radius:10px;overflow:hidden;'
      + 'box-shadow:0 12px 32px rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.6);background:#fff;padding:0';
    pv.innerHTML = '<img style="display:block;width:300px;height:auto;max-height:300px;object-fit:contain">';
    document.body.appendChild(pv);
  }
  const img = pv.querySelector('img');
  $$('#content [data-prev]').forEach(el => {
    el.onmouseenter = () => {
      img.src = el.dataset.prev;
      pv.style.display = 'block';
    };
    el.onmousemove = e => {
      const w = 300, h = pv.offsetHeight || 220;
      let x = e.clientX + 18, y = e.clientY + 18;
      if (x + w + 20 > window.innerWidth) x = e.clientX - w - 18;
      if (y + h + 20 > window.innerHeight) y = Math.max(10, e.clientY - h - 18);
      pv.style.left = x + 'px';
      pv.style.top = y + 'px';
    };
    el.onmouseleave = () => { pv.style.display = 'none'; };
  });
}
VIEWS.houses = async () => {
  const box = $('#content');
  S.sub.house = Object.assign({ building_id:'', status:'', keyword:'', page:1, view:'card' }, S.sub.house || {});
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
      + '<button class="chip ' + (S.sub.house.view==='card'?'on':'') + '" data-act="houseView" data-arg=\'{"v":"card"}\'>卡片</button>'
      + '<button class="chip ' + (S.sub.house.view==='table'?'on':'') + '" data-act="houseView" data-arg=\'{"v":"table"}\'>表格</button>'
      + '<button class="btn ghost" id="btnHImp">批量导入</button>'
      + '<button class="btn" data-act="roomEdit" data-arg=\'{}\'>+ 新增房间</button></div>';

    const stPill = s => s===2 ? '<span class="pill g">已出租</span>' : (s===3 ? '<span class="pill a">维修中</span>' : '<span class="pill n">空置</span>');
    const cardHTML = r => {
      const ph = parseMedia(r.photos), cp = contractPics(r);
      const cover = ph.length
        ? '<div class="thumb-cover" data-prev="' + esc(ph[0].url) + '"><img src="' + esc(ph[0].url) + '" loading="lazy"></div>'
        : '<div class="thumb-cover" style="cursor:default"><div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:#9aa8a4;font-size:12px;background:#f2f6f5">暂无房屋照片</div></div>';
      return '<div class="card roomcard">'
        + cover
        + '<div style="position:absolute;left:8px;top:8px">' + stPill(r.status) + '</div>'
        + (cp.length ? '<div style="position:absolute;right:8px;top:8px;background:rgba(0,0,0,.6);color:#fff;font-size:11px;padding:2px 7px;border-radius:12px">合同图 ' + cp.length + '</div>' : '')
        + '<div style="padding:10px 12px 12px;display:flex;flex-direction:column;gap:6px">'
          + '<div style="display:flex;align-items:baseline;gap:6px"><b style="font-size:14px">' + esc(r.building_name) + ' ' + esc(r.code) + '</b>'
            + '<span class="muted" style="font-size:11.5px">' + esc(r.layout || '') + (r.area ? ' · ' + esc(r.area) + '㎡' : '') + '</span></div>'
          + '<div style="display:flex;align-items:center;gap:8px"><span class="money" style="font-size:16px">¥' + money(r.rent) + '</span>'
            + '<span class="muted" style="font-size:11.5px">押 ' + money(r.deposit) + '</span>'
            + '<span style="flex:1"></span><span class="muted" style="font-size:11.5px">水电 ' + r.water_price + ' / ' + r.elec_price + '</span></div>'
          + '<div style="font-size:12px">' + (r.tenant_names
              ? '<a data-act="roomDetail" data-arg=\'{"id":' + r.id + '}\' style="color:#0d7a5f">' + esc(r.tenant_names) + '</a>'
                + (Number(r.tenant_count) > 1 ? ' <span class="pill b" style="font-size:10.5px">' + r.tenant_count + ' 人</span>' : '')
                + '<span class="muted"> · 到期 ' + esc(r.end_date || '—') + '</span>'
              : '<span class="muted">空置中</span>') + '</div>'
          + '<div style="display:flex;flex-wrap:wrap;gap:4px;min-height:20px">' + furnTags(r.furniture, 5) + '</div>'
          + '<div class="op" style="border-top:1px dashed var(--line);padding-top:8px">'
            + '<a data-act="roomDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a>'
            + '<a data-act="roomEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a>'
            + '<a class="del" data-act="roomDel" data-arg=\'{"id":' + r.id + '}\'>删除</a></div>'
        + '</div></div>';
    };
    const cols = [
      {t:'楼栋 / 房号', f:r => '<div><b>' + esc(r.building_name) + ' ' + esc(r.code) + '</b></div><div class="muted" style="font-size:11.5px">' + esc(r.layout||'') + ' · ' + esc(r.area) + '㎡</div>'},
      {t:'月租 / 押金', f:r => '<div class="money">¥' + money(r.rent) + '</div><div class="muted" style="font-size:11.5px">押 ' + money(r.deposit) + '</div>'},
      {t:'水/电单价', f:r => '<span class="mono">' + r.water_price + ' / ' + r.elec_price + '</span>'},
      {t:'状态', f:r => stPill(r.status)},
      {t:'在租租客', f:r => r.tenant_name
        ? '<a data-act="roomDetail" data-arg=\'{"id":' + r.id + '}\' style="color:#0d7a5f">' + esc(r.tenant_names || r.tenant_name) + '</a>'
          + (Number(r.tenant_count) > 1 ? '<span class="pill b" style="margin-left:4px">' + r.tenant_count + ' 人</span>' : '')
          + '<div class="muted" style="font-size:11.5px">到期 ' + esc(r.end_date||'—') + '</div>'
        : '<span class="muted">—</span>'},
      {t:'房屋图片', w:'96px', f:r => thumbCell(parseMedia(r.photos))},
      {t:'合同图片', w:'96px', f:r => thumbCell(contractPics(r))},
      {t:'家具 / 设施', w:'210px', f:r => furnTags(r.furniture, 4)},
      {t:'操作', w:'150px', f:r => '<div class="op">'
        + '<a data-act="roomDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a>'
        + '<a data-act="roomEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a>'
        + '<a class="del" data-act="roomDel" data-arg=\'{"id":' + r.id + '}\'>删除</a></div>'}
    ];
    const bodyHTML = S.sub.house.view === 'card'
      ? (rooms.list.length
          ? '<div class="roomgrid">' + rooms.list.map(cardHTML).join('') + '</div>'
          : '<div class="empty">暂无房间，先添加楼栋和房间</div>') + pagerHTML(rooms, 'housePage')
      : tableHTML(cols, rooms.list, '暂无房间，先添加楼栋和房间') + pagerHTML(rooms, 'housePage');
    box.innerHTML = chips + bodyHTML;
    initImgPrev();
    $('#hfStatus').value = S.sub.house.status;
    $('#hfStatus').onchange = e => { S.sub.house.status = e.target.value; S.sub.house.page=1; VIEWS.houses(); };
    $('#hfKw').onkeydown = e => { if (e.key==='Enter'){ S.sub.house.keyword = e.target.value.trim(); S.sub.house.page=1; VIEWS.houses(); } };
    $('#btnHImp').onclick = () => openImport({
      title:'批量导入房间', route:'house.importRooms', after:VIEWS.houses,
      tips:'按楼栋名称 + 房号导入。楼栋必须已存在（先在「+ 楼栋」里建好）。',
      cols:[{k:'building',t:'楼栋' ,sample:'悦景公寓',req:true},{k:'code',t:'房号',sample:'1201',req:true},
            {k:'layout',t:'户型',sample:'2室1厅'},{k:'area',t:'面积',sample:'85'},{k:'rent',t:'月租金',sample:'3200',req:true},
            {k:'deposit',t:'押金',sample:'3200'},{k:'water_price',t:'水费单价',sample:'4.5'},{k:'elec_price',t:'电费单价',sample:'1.2'},
            {k:'water_no',t:'水表编号',sample:'W1201'},{k:'elec_no',t:'电表编号',sample:'E1201'},{k:'remark',t:'备注',sample:'示例行，导入前请删除'}]
    });
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.houseFilter = a => { S.sub.house.building_id = a.building_id; S.sub.house.page = 1; VIEWS.houses(); };
ACT.houseView = a => { S.sub.house.view = a.v; VIEWS.houses(); };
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
  ]) + furnitureHTML(room.furniture) + mediaHTML('room', room.photos, room.files, '房屋照片 与 房屋附件'), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.code || !f.building_id) return toast('请选择楼栋并填写房号','err');
    f.photos = MED.room.photos;
    f.files = MED.room.files;
    f.furniture = readFurniture();
    try { await POST('house.roomSave', Object.assign({id:a.id||0}, f)); toast('已保存','ok'); closeDlg(); VIEWS.houses(); }
    catch(e) { toast(e.message,'err'); }
  }});
  setTimeout(() => { initMedia('room'); initFurniture(); }, 0);
};
ACT.roomDetail = async a => {
  const d = await GET('house.roomDetail', {id:a.id});
  const r = d.room, c = d.contract;
  const cs = d.contracts || (c ? [c] : []);
  const stMap = {1:'<span class="pill g">生效中</span>',4:'<span class="pill b">待生效</span>',2:'<span class="pill n">已到期</span>',3:'<span class="pill r">已终止</span>'};
  const crow = cc => '<div class="mini-item">'
    + '<span class="nm"><a data-act="tenantDetail" data-arg=\'{"id":' + cc.tenant_id + '}\'>' + esc(cc.tenant_name) + '</a>'
    + ' <span class="muted" style="font-size:11.5px">' + esc(cc.tenant_phone || '') + '</span></span>'
    + '<span class="muted">' + esc(cc.start_date) + '~' + esc(cc.end_date) + '</span>'
    + '<span class="money">¥' + money(cc.rent) + '</span>'
    + '<a data-act="contractDetail" data-arg=\'{"id":' + cc.id + '}\'>' + esc(cc.contract_no) + '</a> '
    + (stMap[cc.status] || '') + '</div>';
  const active = cs.filter(x => Number(x.status) === 1 || Number(x.status) === 4);
  const history = cs.filter(x => Number(x.status) === 2 || Number(x.status) === 3);
  const bills = d.bills.map(b => '<div class="mini-item"><span class="nm">' + esc(b.period) + ' · ' + ['','租金','水费','电费','物业费','其他'][b.type] + '</span><span class="money">¥' + money(b.amount) + '</span>'
    + '<span class="pill ' + (b.status===1?'g':(b.status===2?'r':'a')) + '">' + ['未收','已收','逾期','已减免'][b.status] + '</span></div>').join('') || '<div class="empty">暂无账单</div>';
  openDlg({ title:'房间详情 · ' + esc(r.building_name) + ' ' + esc(r.code), wide:true, hideOk:true,
    body: '<dl class="kv">'
      + '<dt>楼栋</dt><dd>' + esc(r.building_name) + '（' + esc(r.address||'') + '）</dd>'
      + '<dt>房号 / 户型</dt><dd>' + esc(r.code) + ' / ' + esc(r.layout) + ' / ' + esc(r.area) + '㎡</dd>'
      + '<dt>月租 / 押金</dt><dd class="money">¥' + money(r.rent) + ' / ¥' + money(r.deposit) + '</dd>'
      + '<dt>水电单价</dt><dd>' + r.water_price + ' 元/吨 · ' + r.elec_price + ' 元/度</dd>'
      + '<dt>表号</dt><dd>' + esc(r.water_no||'—') + ' / ' + esc(r.elec_no||'—') + '</dd>'
      + '<dt>在租租客</dt><dd>' + (active.length ? '<div class="mini-list">' + active.map(crow).join('') + '</div><span class="muted" style="font-size:11.5px">同一时间段只允许一份合同；不同租期可先后出租</span>' : '<span class="muted">无（同一时间段只能签一份合同，到期后可再签新租客）</span>') + '</dd>'
      + '<dt>历史合同</dt><dd>' + (history.length ? '<div class="mini-list">' + history.slice(0,8).map(crow).join('') + '</div>' : '<span class="muted">无</span>') + '</dd>'
      + '<dt>家具 / 设施</dt><dd>' + furnTags(r.furniture, 20) + '</dd>'
      + '<dt>备注</dt><dd>' + esc(r.remark||'—') + '</dd>'
      + '<dt>照片 / 附件</dt><dd>' + ((function(){
          const ph = parseMedia(r.photos), fl = parseMedia(r.files);
          const v = (ph.length ? ph.map(p => '<a href="' + esc(p.url) + '" target="_blank"><img src="' + esc(p.url) + '" style="width:110px;height:82px;object-fit:cover;border-radius:8px;margin-right:8px;border:1px solid var(--line)"></a>').join('') : '')
            + (fl.length ? '<div style="margin-top:8px;font-size:12.5px">' + fl.map(f => '📎 <a href="' + esc(f.url) + '" target="_blank">' + esc(f.name||f.url) + '</a>').join('　') + '</div>' : '');
          return v || '<span class="muted">无</span>';
        })()) + '</dd>'
      + '</dl><div style="margin:16px 0 8px;font-weight:600;font-size:13px">近期账单</div><div class="mini-list">' + bills + '</div>'
      + (active.length
          ? '<div style="margin-top:12px;font-size:12.5px;line-height:1.7"><span class="pill g">已出租</span> 当前合同 '
            + '<a data-act="contractDetail" data-arg=\'{"id":' + active[0].id + '}\' style="color:#0d7a5f">' + esc(active[0].contract_no) + '</a>'
            + '（' + esc(active[0].start_date) + '~' + esc(active[0].end_date) + '，' + esc(active[0].tenant_name) + '）'
            + (active.length > 1 ? ' 等 ' + active.length + ' 份' : '')
            + (Number(active[0].status) === 1 ? '　<a data-act="contractRenew" data-arg=\'{"id":' + active[0].id + '}\'>续租</a>' : '')
            + (Number(active[0].status) === 1 || Number(active[0].status) === 4 ? '　<a class="del" data-act="contractStop" data-arg=\'{"id":' + active[0].id + '}\'>终止合同</a>' : '')
            + '<div class="hint" style="margin:4px 0 0">该房间当前已有生效/待生效合同，同一时间段只能有一份合同，所以不再提供「新建合同」；要换租客请先在合同详情终止当前合同，或等合同到期后再签新合同。</div></div>'
          : '<div style="margin-top:12px;font-size:12.5px;line-height:1.7"><a data-act="contractNew" data-arg=\'{"room_id":' + r.id + '}\' style="color:#0d7a5f">+ 为这个房间新建合同（选租客）</a>'
            + '<div class="hint" style="margin:4px 0 0">来访客要先在 H5 自行注册账号（登录页「注册」），你就能在租客档案里看到他；签完合同记得打印 → 签字 → 拍照回传「签字件」。</div></div>')});
};
ACT.roomDel = async a => {
  if (!confirm('确定删除该房间？删除后进回收站，可在「系统 › 回收站」恢复。')) return;
  try { await POST('house.roomDelete', {id:a.id}); toast('已移入回收站','ok'); VIEWS.houses(); } catch(e) { toast(e.message,'err'); }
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
      {t:'租住房间', f:r => r.room_list
        ? '<a data-act="tenantDetail" data-arg=\'{"id":' + r.id + '}\' style="color:#0d7a5f">' + esc(r.room_list) + '</a>'
          + (Number(r.room_count) > 1 ? '<span class="pill b" style="margin-left:4px">' + r.room_count + ' 套</span>' : '')
        : '<span class="muted">未在租</span>'},
      {t:'状态', f:r => r.status===1 ? '<span class="pill g">在租</span>' : '<span class="pill n">已退租</span>'},
      {t:'证件', f:r => (r.id_card_state ? '<span class="pill b">号已录入</span>' : '<span class="muted">号未录入</span>')
        + '<div style="font-size:11px;margin-top:3px">' + (Number(r.id_front_exists)===1 && Number(r.id_back_exists)===1
            ? '<span class="pill g">身份证照 正+反</span>'
            : (Number(r.id_front_exists)===1 || Number(r.id_back_exists)===1
                ? '<span class="pill a">证件照 ' + (Number(r.id_front_exists)===1?'仅正面':'仅反面') + '</span>'
                : '<span class="muted">无证件照</span>')) + '</div>'},
      {t:'紧急联系人', f:r => esc(r.emergency_name||'—') + '<div class="muted" style="font-size:11.5px">' + esc(r.emergency_phone||'') + '</div>'},
      {t:'操作', w:'140px', f:r => '<div class="op"><a data-act="tenantDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a><a data-act="tenantEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a><a class="del" data-act="tenantDel" data-arg=\'{"id":' + r.id + '}\'>删除</a></div>'}
    ];
    box.innerHTML = '<div class="toolbar"><input class="inp" id="tw" placeholder="姓名或手机号" value="' + esc(S.sub.tenant.keyword) + '">'
      + '<button class="btn ghost" data-act="tenantImport" data-arg=\'{}\'>批量导入</button>'
      + '<div class="sp"></div><button class="btn" data-act="tenantEdit" data-arg=\'{}\'>+ 新增租客</button></div>'
      + tableHTML(cols, d.list) + pagerHTML(d, 'tenantPage');
    $('#tw').onkeydown = e => { if (e.key === 'Enter') { S.sub.tenant.keyword = e.target.value.trim(); S.sub.tenant.page = 1; VIEWS.tenants(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.tenantPage = a => { S.sub.tenant.page = a.page; VIEWS.tenants(); };
ACT.tenantImport = () => openImport({
  title:'批量导入租客', route:'tenant.import', after:VIEWS.tenants,
  tips:'姓名必填；手机号重复的行会跳过。身份证号会加密存储。',
  cols:[{k:'name',t:'姓名',sample:'张伟',req:true},{k:'phone',t:'手机号',sample:'13800138024',req:true},
        {k:'gender',t:'性别',sample:'男'},{k:'id_card',t:'身份证号',sample:''},
        {k:'emergency_name',t:'紧急联系人',sample:'张母'},{k:'emergency_phone',t:'紧急联系电话',sample:'13800138025'},
        {k:'remark',t:'备注',sample:''}]
});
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
  ]) + (a.id ? idPhotoBlock(t) : '<div class="hint">身份证照片可在保存后进入编辑页上传（加密存储，需查看密码）。</div>'), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.name) return toast('请填写姓名','err');
    try { await POST('tenant.save', Object.assign({id:a.id||0}, f)); toast('已保存','ok'); closeDlg(); VIEWS.tenants(); } catch(e) { toast(e.message,'err'); }
  }});
  if (a.id) setTimeout(() => initIdPhotoBox(a.id, t), 0);
};
ACT.tenantDetail = async a => {
  const d = await GET('tenant.detail', {id:a.id});
  const t = d.tenant;
  const stMap = {1:'<span class="pill g">生效中</span>',4:'<span class="pill b">待生效</span>',2:'<span class="pill n">已到期</span>',3:'<span class="pill r">已终止</span>'};
  const cs = (d.contracts || []).map(c => '<div class="mini-item">'
    + '<span class="nm"><a data-act="roomDetail" data-arg=\'{"id":' + c.room_id + '}\'>' + esc(c.building_name) + ' ' + esc(c.code) + '</a></span>'
    + '<span class="muted">' + esc(c.start_date) + '~' + esc(c.end_date) + '</span>'
    + '<span class="money">¥' + money(c.rent) + '</span>'
    + '<a data-act="contractDetail" data-arg=\'{"id":' + c.id + '}\'>' + esc(c.contract_no) + '</a>'
    + (stMap[c.status] || '') + '</div>').join('') || '<div class="empty">暂无合同</div>';
  openDlg({ title:'租客详情', hideOk:true, body: '<dl class="kv">'
    + '<dt>姓名</dt><dd>' + esc(t.name) + '</dd><dt>手机号</dt><dd>' + esc(t.phone) + '</dd>'
    + '<dt>身份证号</dt><dd>' + esc(t.id_card_masked || '未录入') + ' <span class="muted" style="font-size:11px">（脱敏展示）</span></dd>'
    + '<dt>身份证照片</dt><dd>' + (Number(t.id_front_exists)===1
        ? '正面：<a data-act="idPhotoView" data-arg=\'{"tid":' + t.id + ',"side":"front"}\' style="color:#0d7a5f">查看（需密码）</a>'
        : '<span class="muted">正面未上传</span>')
      + '　' + (Number(t.id_back_exists)===1
        ? '反面：<a data-act="idPhotoView" data-arg=\'{"tid":' + t.id + ',"side":"back"}\' style="color:#0d7a5f">查看（需密码）</a>'
        : '<span class="muted">反面未上传</span>')
      + ' <span class="muted" style="font-size:11px">（加密存储，可在「编辑」里上传/更换）</span></dd>'
    + '<dt>紧急联系人</dt><dd>' + esc(t.emergency_name||'—') + ' ' + esc(t.emergency_phone||'') + '</dd>'
    + '<dt>备注</dt><dd>' + esc(t.remark||'—') + '</dd></dl>'
    + '<div style="margin:16px 0 8px;font-weight:600;font-size:13px">合同 / 租住房屋</div>'
    + (cs ? '<div class="mini-list">' + cs + '</div>' : '<div style="border:1px dashed var(--line);border-radius:10px;padding:12px;background:#fbfcfc;font-size:12.5px;line-height:1.7">'
        + '这位租客还没有合同。<br>① 点下面的「为这位租客新建合同」→ ② 选房间、填租期租金 → ③ 在合同详情「打印合同」→ ④ 双方签字后拍照，回到合同详情上传「签字件」。</div>')
    + '<div style="margin-top:12px;display:flex;gap:10px;align-items:center"><a data-act="contractNew" data-arg=\'{"tenant_id":' + t.id + '}\' style="color:#0d7a5f">+ 为这位租客新建合同（选房间并签）</a>'
    + '<span class="hint" style="margin:0">同一租客可签多套房间，签完在「租住房屋」里都能看到</span></div>'});
};
ACT.tenantDel = async a => {
  if (!confirm('确定删除该租客档案？删除后进回收站，可随时恢复。')) return;
  try { await POST('tenant.delete', {id:a.id}); toast('已移入回收站','ok'); VIEWS.tenants(); } catch(e) { toast(e.message,'err'); }
};

/* ---------- 身份证照片（加密 + 密码查看） ---------- */
function idPhotoBlock(t){
  const row = (side, label, exists) => '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px dashed var(--line);flex-wrap:wrap">'
    + '<div style="width:96px;font-size:12.5px">' + label + '</div>'
    + '<div style="flex:1;font-size:12.5px">' + (exists ? '<span class="pill g">已上传（加密）</span>' : '<span class="muted">未上传</span>') + '</div>'
    + '<button type="button" class="btn ghost sm" data-idp-upload="' + side + '">上传 / 更换</button>'
    + (exists
        ? '<button type="button" class="btn ghost sm" data-idp-view="' + side + '">查看</button>'
          + '<a data-idp-del="' + side + '" style="color:#8d1c13;cursor:pointer;font-size:12.5px">删除</a>'
        : '')
    + '<input type="file" accept="image/*" hidden data-idp-file="' + side + '"></div>';
  return '<div class="fi full"><span>身份证照片（正反面，加密存储）</span>'
    + row('front', '正面（人像面）', Number(t.id_front_exists) === 1)
    + row('back', '反面（国徽面）', Number(t.id_back_exists) === 1)
    + '<div class="hint">照片 AES-256-GCM 加密后存放在 web 根之外，数据库只存文件名，任何 URL 都拿不到原图；查看必须输入「证件查看密码」，密码只有管理员能在「系统参数」设置/重置。上传、更换、删除、查看、密码重置全部写审计日志。</div></div>';
}
function initIdPhotoBox(tid, t){
  const root = $('#dlgBody');
  if (!root) return;
  root.querySelectorAll('[data-idp-upload]').forEach(btn => {
    btn.onclick = () => { const inp = root.querySelector('[data-idp-file="' + btn.dataset.idpUpload + '"]'); if (inp) inp.click(); };
  });
  root.querySelectorAll('[data-idp-file]').forEach(inp => {
    inp.onchange = async () => {
      const f = inp.files[0];
      inp.value = '';
      if (!f) return;
      if (f.size > 8 * 1024 * 1024) return toast('图片需在 8MB 以内','err');
      const side = inp.dataset.idpFile;
      const fd = new FormData(); fd.append('file', f);
      try {
        const res = await fetch(CFG.api + 'upload.php?r=idphoto&tenant_id=' + tid + '&side=' + side, {
          method:'POST', body:fd, credentials:'same-origin', headers:{ 'X-CSRF-Token': S.csrf }
        });
        const txt = await res.text();
        let d; try { d = JSON.parse(txt); } catch(e) { throw new Error('上传失败：HTTP ' + res.status); }
        if (d.code !== 0) throw new Error(d.msg || '上传失败');
        toast((side === 'front' ? '身份证正面' : '身份证反面') + ' 已加密上传','ok');
        closeDlg(); ACT.tenantEdit({id:tid});
      } catch(e) { toast(e.message,'err'); }
    };
  });
  root.querySelectorAll('[data-idp-view]').forEach(btn => {
    btn.onclick = () => ACT.idPhotoView({tid:tid, side:btn.dataset.idpView});
  });
  root.querySelectorAll('[data-idp-del]').forEach(a => {
    a.onclick = async () => {
      if (!confirm('删除这张身份证照片？加密文件会一并销毁，删除有日志。')) return;
      try { await POST('tenant.idPhotoDel', {id:tid, side:a.dataset.idpDel}); toast('已删除','ok'); closeDlg(); ACT.tenantEdit({id:tid}); }
      catch(e) { toast(e.message,'err'); }
    };
  });
}
async function fetchIdPhoto(tid, side, pwd){
  const res = await fetch(CFG.api + 'index.php?r=tenant.idPhotoView&id=' + tid + '&side=' + side + '&pwd=' + encodeURIComponent(pwd), {credentials:'same-origin'});
  if (!res.ok) {
    let msg = '查看失败（' + res.status + '）';
    try { const j = await res.json(); msg = j.msg || msg; } catch(e) {}
    throw new Error(msg);
  }
  return await res.blob();
}
ACT.idPhotoView = a => {
  openDlg({ title:'查看身份证照片 · ' + (a.side === 'front' ? '正面' : '反面'), body: formHTML([
    {k:'pwd', label:'证件查看密码', type:'password', req:true, ph:'8-20 位，忘记请让管理员在系统参数重置'},
  ]) + '<div class="hint">每次查看都要输密码，密码错误会记日志；照片只在本页临时显示，不落盘、不缓存。</div>', okText:'解密查看', onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.pwd) return toast('请输入查看密码','err');
    try {
      const blob = await fetchIdPhoto(a.tid, a.side, f.pwd);
      const url = URL.createObjectURL(blob);
      openDlg({ title:'身份证照片 · ' + (a.side === 'front' ? '正面' : '反面'), wide:true, hideOk:true,
        body: '<div style="text-align:center"><img src="' + url + '" style="max-width:100%;max-height:70vh;border:1px solid var(--line);border-radius:8px" onload=""></div>'
          + '<div class="hint">仅供核对使用，请勿截图外传；关闭窗口后临时链接即失效。</div>' });
      setTimeout(() => { const ov = $('#mask'); if (ov) ov.addEventListener('click', () => URL.revokeObjectURL(url), { once:true }); }, 0);
    } catch(e) { toast(e.message,'err'); }
  }});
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
      {t:'房间', f:r => '<a data-act="roomDetail" data-arg=\'{"id":' + r.room_id + '}\' style="color:#0d7a5f">' + esc(r.building_name) + ' ' + esc(r.room_code) + '</a>'},
      {t:'租客', f:r => '<a data-act="tenantDetail" data-arg=\'{"id":' + r.tenant_id + '}\' style="color:#0d7a5f">' + esc(r.tenant_name) + '</a><div class="muted" style="font-size:11.5px">' + esc(r.tenant_phone) + '</div>'},
      {t:'租期', f:r => esc(r.start_date) + '<div class="muted" style="font-size:11.5px">至 ' + esc(r.end_date) + '</div>'},
      {t:'月租', f:r => '<span class="money">¥' + money(r.rent) + '</span><div class="muted" style="font-size:11.5px">' + ('付' + r.pay_cycle + '个月') + '</div>'},
      {t:'剩余', f:r => r.status===1 ? (Number(r.days_left) <= 30 ? '<span class="pill r">' + r.days_left + ' 天</span>' : '<span class="muted">' + r.days_left + ' 天</span>') : '<span class="muted">—</span>'},
      {t:'状态', f:r => st(r.status)},
      {t:'操作', w:'280px', f:r => '<div class="op"><a data-act="contractDetail" data-arg=\'{"id":' + r.id + '}\'>详情</a>'
        + '<a data-act="contractEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a>'
        + '<a data-act="contractDoc" data-arg=\'{"id":' + r.id + '}\'>合同文本</a>'
        + (r.status===1||r.status===2 ? '<a data-act="contractRenew" data-arg=\'{"id":' + r.id + '}\'>续租</a>' : '')
        + (r.status===1||r.status===4 ? '<a class="del" data-act="contractStop" data-arg=\'{"id":' + r.id + '}\'>终止</a>' : '') + '</div>'}
    ];
    const chips = ['','1','2','3','4'].map((v,i) =>
      '<button class="chip ' + (String(S.sub.contract.status)===v?'on':'') + '" data-act="contractFilter" data-arg=\'{"status":"' + v + '"}\'>'
      + ['全部','生效中','已到期','已终止','待生效'][i] + '</button>').join('');
    box.innerHTML = '<div class="toolbar">' + chips
      + '<button class="chip ' + (S.sub.contract.expiring?'on':'') + '" data-act="contractExpiring" data-arg=\'{}\'>30 天内到期</button>'
      + '<div class="sp"></div><input class="inp" id="cw" placeholder="合同号/租客/房号" value="' + esc(S.sub.contract.keyword) + '">'
      + '<button class="btn ghost" data-act="contractImport" data-arg=\'{}\'>批量导入</button>'
      + '<button class="btn" data-act="contractNew" data-arg=\'{}\'>+ 新建合同</button></div>'
      + tableHTML(cols, d.list) + pagerHTML(d, 'contractPage');
    $('#cw').onkeydown = e => { if (e.key==='Enter'){ S.sub.contract.keyword = e.target.value.trim(); S.sub.contract.page=1; VIEWS.contracts(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.contractFilter = a => { S.sub.contract.status = a.status; S.sub.contract.page=1; VIEWS.contracts(); };
ACT.contractExpiring = () => { S.sub.contract.expiring = S.sub.contract.expiring ? 0 : 1; S.sub.contract.page=1; VIEWS.contracts(); };
ACT.contractPage = a => { S.sub.contract.page = a.page; VIEWS.contracts(); };
ACT.contractImport = () => openImport({
  title:'批量导入合同', route:'contract.import', after:VIEWS.contracts,
  tips:'房间要先有（楼栋+房号），租客要先建档案（按手机号匹配，填姓名仅在有唯一同名时生效）。日期格式 2026-01-01。',
  cols:[{k:'building',t:'楼栋',sample:'悦景公寓'},{k:'room',t:'房号',sample:'1201',req:true},
        {k:'tenant_phone',t:'租客手机号',sample:'13800138024',req:true},{k:'tenant_name',t:'租客姓名',sample:'张伟'},
        {k:'start_date',t:'起租日期',sample:'2026-01-01',req:true},{k:'end_date',t:'到期日期',sample:'2026-12-31',req:true},
        {k:'rent',t:'月租金',sample:'3200'},{k:'deposit',t:'押金',sample:'3200'},
        {k:'pay_cycle',t:'付款周期(月)',sample:'1'},{k:'contract_no',t:'合同号(留空自动生成)',sample:''},
        {k:'remark',t:'备注',sample:''}]
});

async function contractForm(a){
  const isEdit = !!(a && a.id);
  let c = { room_id:'', tenant_id:'', start_date:today(), end_date:'', rent:'', deposit:'',
            pay_cycle:1, sign_date:today(), remark:'', photos:'', files:'', sign_mode:'template', tpl_id:0 };
  if (isEdit) { const d = await GET('contract.detail', {id:a.id}); c = d.contract; }
  const [rooms, tenants, tpls] = await Promise.all([GET('house.rooms', {size:100}), GET('tenant.list', {size:100}), GET('system.tplList')]);
  const rOpts = rooms.list.map(r => ({v:r.id, t:r.building_name + ' ' + r.code + '（' + money(r.rent) + ' 元/月）'}));
  const tOpts = tenants.list.map(t => ({v:t.id, t:t.name + ' ' + t.phone}));
  if (!rOpts.length || !tOpts.length) return toast('请先添加房间和租客','err');
  const tplList = (tpls.list && tpls.list.length) ? tpls.list : [{id:0,name:'内置标准版（系统默认）',is_default:1}];
  const tplOpts = tplList.map(t => ({v:t.id, t:t.name + (t.is_default ? '（默认）' : '')}));
  const curTpl = tplOpts.some(o => String(o.v) === String(c.tpl_id)) ? c.tpl_id : (tplList.find(t => t.is_default) || tplList[0]).id;
  const plusYear = (function(){ const d=new Date(); d.setFullYear(d.getFullYear()+1); return d.toISOString().slice(0,10); })();
  if (!isEdit && a && a.room_id) { c.room_id = a.room_id; }
  if (!isEdit && a && a.tenant_id) { c.tenant_id = a.tenant_id; }
  if (!isEdit) { c.end_date = plusYear; }
  openDlg({ title: isEdit ? ('编辑合同 ' + esc(c.contract_no)) : '新建租赁合同', wide:true, body: formHTML([
    {k:'room_id', label:'出租房间', type:'select', options:rOpts, value:c.room_id || rOpts[0].v, req:true},
    {k:'tenant_id', label:'租客', type:'select', options:tOpts, value:c.tenant_id || tOpts[0].v, req:true},
    {k:'start_date', label:'起租日期', type:'date', value:c.start_date || today(), req:true},
    {k:'end_date', label:'到期日期', type:'date', value:c.end_date || plusYear, req:true},
    {k:'rent', label:'月租金（元）', type:'number', step:'0.01', value:c.rent || ''},
    {k:'deposit', label:'押金（元）', type:'number', step:'0.01', value:c.deposit || ''},
    {k:'pay_cycle', label:'付款周期', type:'select', value:c.pay_cycle || 1, options:[{v:1,t:'月付'},{v:3,t:'季付'},{v:6,t:'半年付'},{v:12,t:'年付'}]},
    {k:'sign_date', label:'签订日期', type:'date', value:c.sign_date || today()},
    {k:'sign_mode', label:'签约方式', type:'select', value:c.sign_mode || 'template', options:[
      {v:'template', t:'选模板打印 → 双方手写签字'},
      {v:'upload', t:'上传已签字的制式合同'}]},
    {k:'tpl_id', label:'合同模板（模板打印时使用）', type:'select', options:tplOpts, value:curTpl},
    {k:'remark', label:'补充条款 / 备注', full:true, value:c.remark || ''},
  ]) + '<div id="signTip" class="hint" style="margin:2px 0 10px"></div>'
     + mediaHTML('contract', c.photos, c.files, '合同照片 与 合同附件（上传制式合同时须含签字页）'), onOk: async () => {
    const f = readForm($('#dlgBody'));
    f.photos = MED.contract.photos;
    f.files = MED.contract.files;
    if (f.sign_mode === 'upload') {
      f.tpl_id = 0;
      if (!f.photos.length) return toast('上传制式合同请先上传合同照片（至少签字页 1 张）','err');
    } else {
      if (!f.tpl_id) return toast('请选择合同模板','err');
    }
    try { await POST('contract.save', Object.assign({id: isEdit ? a.id : 0}, f)); toast(isEdit ? '合同已更新' : '合同已创建','ok'); closeDlg(); VIEWS.contracts(); }
    catch(e) { toast(e.message,'err'); }
  }});
  setTimeout(() => {
    initMedia('contract');
    const sel = $('#dlgBody [data-k="sign_mode"]');
    const tplRow = $('#dlgBody [data-k="tpl_id"]');
    const mediaRow = $('#medBox_contract') ? $('#medBox_contract').closest('.fi') : null;
    const tip = $('#signTip');
    const sync = () => {
      const up = sel && sel.value === 'upload';
      if (tplRow) tplRow.closest('.fi').style.display = up ? 'none' : '';
      if (mediaRow) mediaRow.style.opacity = up ? '1' : '.85';
      if (tip) tip.innerHTML = up
        ? '<b>上传制式合同</b>：不能再选模板。请把已签字的整份合同拍照/扫描上传（至少含双方签字页），系统按「上传件」存档，仍占用该房该租期的合同名额。'
        : '<b>选模板打印</b>：创建后在合同详情点「打印合同（手写签字用）」，模板签名处留白，双方用黑色签字笔手写签名，再拍照上传签字件；无需上传整份合同。';
    };
    if (sel) sel.addEventListener('change', sync);
    sync();
  }, 0);
}
ACT.contractNew = a => contractForm(a && (a.room_id || a.tenant_id) ? { room_id:a.room_id, tenant_id:a.tenant_id } : {});
ACT.contractEdit = a => contractForm(a);

ACT.contractDetail = async a => {
  const d = await GET('contract.detail', {id:a.id});
  const c = d.contract;
  const bills = d.bills.map(b => '<div class="mini-item"><span class="nm">' + esc(b.period) + ' · ' + ['','租金','水费','电费','物业费','其他'][b.type] + '</span><span class="money">¥' + money(b.amount) + '</span><span class="pill ' + (b.status===1?'g':(b.status===2?'r':'a')) + '">' + ['未收','已收','逾期','已减免'][b.status] + '</span></div>').join('') || '<div class="empty">暂无账单</div>';
  const ph = parseMedia(c.photos), fl = parseMedia(c.files);
  const mediaView = (ph.length ? '<div style="margin-top:10px">' + ph.map(p => '<a href="' + esc(p.url) + '" target="_blank"><img src="' + esc(p.url) + '" style="width:110px;height:82px;object-fit:cover;border-radius:8px;margin-right:8px;border:1px solid var(--line)"></a>').join('') + '</div>' : '')
    + (fl.length ? '<div style="margin-top:8px;font-size:12.5px">' + fl.map(f => '📎 <a href="' + esc(f.url) + '" target="_blank">' + esc(f.name || f.url) + '</a>').join('　') + '</div>' : '');
  const sp = parseMedia(c.sign_photos);
  const signBox = '<div style="margin:16px 0 8px;font-weight:600;font-size:13px">签字件 <span class="tag-mini">打印 → 双方签字 → 拍照上传，可删可换</span></div>'
    + '<div id="signBox_' + c.id + '" style="border:1px dashed var(--line);border-radius:10px;padding:10px;background:#fbfcfc"></div>'
    + '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">'
      + (c.sign_mode === 'upload' ? '' : '<button type="button" class="btn ghost" data-act="contractDoc" data-arg=\'{"id":' + c.id + '}\'>🖨 打印合同（手写签字用）</button>')
      + '<button type="button" class="btn ghost" id="signBtn_' + c.id + '">＋ 上传签字照片</button>'
      + '<span class="hint" style="margin:0;align-self:center">手机拍照即可，自动压缩；同一合同可传多张（正页/尾页/骑缝）</span>'
      + '<input type="file" accept="image/*" multiple hidden id="signInp_' + c.id + '">'
    + '</div>';
  openDlg({ title:'合同 ' + esc(c.contract_no), wide:true, hideOk:true,
    body: '<dl class="kv"><dt>房间</dt><dd><a data-act="roomDetail" data-arg=\'{"id":' + c.room_id + '}\' style="color:#0d7a5f">' + esc(c.building_name) + ' ' + esc(c.room_code) + '</a></dd>'
      + '<dt>租客</dt><dd><a data-act="tenantDetail" data-arg=\'{"id":' + c.tenant_id + '}\' style="color:#0d7a5f">' + esc(c.tenant_name) + '</a> ' + esc(c.tenant_phone) + '</dd>'
      + '<dt>租期</dt><dd>' + esc(c.start_date) + ' ~ ' + esc(c.end_date) + '</dd>'
      + '<dt>租金 / 押金</dt><dd class="money">¥' + money(c.rent) + ' / ¥' + money(c.deposit) + '</dd>'
      + '<dt>付款周期</dt><dd>' + '每 ' + c.pay_cycle + ' 个月一付' + '</dd>'
      + '<dt>状态</dt><dd>' + ['','生效中','已到期','已终止','待生效'][c.status] + (c.terminated_at ? '（' + esc(c.terminated_at) + '）' : '') + '</dd>'
      + '<dt>签约方式</dt><dd>' + (c.sign_mode === 'upload' ? '<span class="pill b">上传制式合同</span>（已签字件存档，见下方照片）' : '<span class="pill g">模板打印 + 手写签字</span>　模板：' + esc(c.tpl_name || '内置标准版') + (c.sign_photos && parseMedia(c.sign_photos).length ? '' : '　<span class="muted">（签字件待上传）</span>')) + '</dd>'
      + '<dt>备注</dt><dd>' + esc(c.remark||'—') + '</dd>'
      + '<dt>照片 / 附件</dt><dd>' + (mediaView || '<span class="muted">无</span>') + '</dd></dl>'
      + '<div style="margin:16px 0 8px;font-weight:600;font-size:13px">账单记录</div><div class="mini-list">' + bills + '</div>'
      + signBox});
  initContractSign(c.id, sp);
};
function initContractSign(id, photos){
  const box = $('#signBox_' + id);
  if (!box) return;
  let list = photos.slice();
  const paint = () => {
    box.innerHTML = list.length ? list.map((p,i) => '<div style="position:relative;display:inline-block;margin:0 8px 8px 0">'
        + '<a href="' + esc(p.url) + '" target="_blank"><img src="' + esc(p.url) + '" style="width:96px;height:72px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"></a>'
        + '<a data-si="' + i + '" title="删除这张" style="position:absolute;right:-6px;top:-6px;width:18px;height:18px;line-height:17px;text-align:center;'
        + 'background:#8d1c13;color:#fff;border-radius:50%;font-size:11px;cursor:pointer">×</a></div>').join('')
      : '<div class="muted" style="font-size:12px">还没有签字件：先点「打印合同」，双方签字后拍照上传</div>';
  };
  const save = () => POST('contract.signSave', {id:id, photos:list});
  paint();
  box.onclick = async e => {
    const a = e.target.closest('[data-si]');
    if (!a) return;
    if (!confirm('删除这张签字件？删除后可重新上传。')) return;
    list.splice(Number(a.dataset.si), 1);
    try { await save(); paint(); toast('已删除','ok'); } catch(err) { toast(err.message,'err'); }
  };
  const btn = $('#signBtn_' + id), inp = $('#signInp_' + id);
  if (btn) btn.onclick = () => inp.click();
  if (inp) inp.onchange = async () => {
    for (const f of Array.from(inp.files || [])) {
      try {
        const d = await uploadMedia('image', f);
        list.push({url:d.url, name:f.name});
        await save(); paint();
      } catch(err) { toast(err.message,'err'); }
    }
    inp.value = '';
  };
}
ACT.contractDoc = async a => {
  const w = window.open('', '_blank');
  try {
    const d = await GET('contract.doc', {id:a.id});
    if (!w) { toast('弹窗被拦截，请允许本页使用弹窗','err'); return; }
    w.document.open();
    w.document.write('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>合同 ' + esc(d.contract_no) + '</title>'
      + '<style>' + d.style
      + ' .pbar{position:fixed;right:24px;top:18px;z-index:9}'
      + ' .pbar button{padding:8px 16px;border:0;border-radius:6px;background:#0d7a5f;color:#fff;font-size:13px;cursor:pointer}'
      + ' @media print{.pbar{display:none} body{background:#fff}}</style></head><body>'
      + '<div class="pbar"><button onclick="window.print()">打印 / 另存 PDF</button></div>'
      + '<div class="wrap">' + d.html + '</div></body></html>');
    w.document.close();
  } catch(e) { if (w) w.close(); toast(e.message,'err'); }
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
  S.sub.bill = Object.assign({period:curPeriod(), status:'', keyword:'', page:1}, S.sub.bill || {});
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('bill.matrix', S.sub.bill);
    const mny = v => Number(v) > 0 ? '<span class="money">¥' + money(v) + '</span>' : '<span class="muted">—</span>';
    const feeCell = (r, type, val) => '<input class="inp fee-inp" data-fee="1" data-room="' + r.room_id + '" data-period="' + esc(r.period) + '" data-type="' + type + '" data-old="' + (Number(val) || 0) + '" type="number" step="0.01" min="0" value="' + (Number(val) > 0 ? Number(val).toFixed(2) : '') + '" placeholder="手输" style="width:86px;min-width:64px;text-align:right;padding:5px 8px;font-size:12.5px">';
    const stOf = r => {
      if (Number(r.paid) >= Number(r.total) - 0.001) return '<span class="pill g">已结清</span>';
      if (Number(r.has_overdue) === 1) return '<span class="pill r">逾期</span>';
      return '<span class="pill a">未结清</span>';
    };
    const cols = [
      {t:'房间 / 租客', f:r => '<a data-act="roomDetail" data-arg=\'{"id":' + r.room_id + '}\' style="color:#0d7a5f"><b>' + esc(r.building_name) + ' ' + esc(r.room_code) + '</b></a>'
        + '<div class="muted" style="font-size:11.5px">' + esc(r.tenant_name || '—') + '</div>'},
      {t:'账期', f:r => '<span class="mono">' + esc(r.period) + '</span>'},
      {t:'房租', f:r => mny(r.rent)},
      {t:'水费', w:'110px', f:r => feeCell(r, 2, r.water)},
      {t:'电费', w:'110px', f:r => feeCell(r, 3, r.elec)},
      {t:'物业费', w:'110px', f:r => feeCell(r, 4, r.property)},
      {t:'其他', w:'110px', f:r => feeCell(r, 5, r.other)},
      {t:'合计', f:r => '<span class="money" style="font-size:14.5px">¥' + money(r.total) + '</span>'},
      {t:'已收', f:r => '<span class="money ' + (Number(r.paid) > 0 ? '' : 'muted') + '">¥' + money(r.paid) + '</span>'},
      {t:'状态', f:r => stOf(r)},
      {t:'操作', w:'180px', f:r => '<div class="op">'
        + (Number(r.unpaid_cnt) > 0
            ? '<a data-act="billPayGroup" data-arg=\'{"room_id":' + r.room_id + ',"period":"' + esc(r.period) + '","left":' + (Number(r.total)-Number(r.paid)).toFixed(2) + '}\'>合并收款</a>'
            : '<span class="muted" style="font-size:12px">已结清</span>')
        + '<a data-act="billItems" data-arg=\'{"room_id":' + r.room_id + ',"period":"' + esc(r.period) + '"}\'>明细</a>'
        + '</div>'}
    ];
    box.innerHTML = '<div class="toolbar">'
      + '<input class="inp" id="bp" type="month" value="' + esc(S.sub.bill.period) + '" style="min-width:130px">'
      + ['','0','1','2'].map((v,i) => '<button class="chip ' + (String(S.sub.bill.status)===v?'on':'') + '" data-act="billFilter" data-arg=\'{"status":"' + v + '"}\'>' + ['全部','未结清','已结清','逾期'][i] + '</button>').join('')
      + '<div class="sp"></div>'
      + '<input class="inp" id="bw" placeholder="房间/租客" value="' + esc(S.sub.bill.keyword) + '">'
      + '<button class="btn ghost" data-act="billExport" data-arg=\'{}\'>导出 CSV</button>'
      + '<button class="btn ghost" data-act="billImport" data-arg=\'{}\'>批量导入</button>'
      + '<button class="btn ghost" data-act="billManual" data-arg=\'{}\'>手工建账</button>'
      + '<button class="btn" data-act="billGenerate" data-arg=\'{}\'>生成本期租金账单</button></div>'
      + '<div class="hint" style="margin:0 0 8px">一张表＝一个房间一个账期：房租 + 水费 + 电费 + 物业 + 其他 汇总。水/电/物业/其他可以直接在格子里手输，改完回车或点别处即保存（每次改动都写审计日志）；抄表保存后水电金额会自动同步到这张表。</div>'
      + tableHTML(cols, d.list, '本期暂无账单，点「生成本期租金账单」或「手工建账」') + pagerHTML(d, 'billPage');
    const saveFee = async (inp) => {
      const raw = inp.value.trim();
      const amt = raw === '' ? 0 : Number(raw);
      if (!isFinite(amt) || amt < 0) { toast('金额不合法','err'); inp.value = inp.dataset.old && Number(inp.dataset.old) > 0 ? Number(inp.dataset.old).toFixed(2) : ''; return; }
      const old = Number(inp.dataset.old || 0);
      if (Math.abs(old - amt) < 0.001) return;
      const tp = {2:'水费',3:'电费',4:'物业费',5:'其他'}[inp.dataset.type] || '费用';
      if (!confirm('把「' + tp + '」从 ¥' + money(old) + ' 改成 ¥' + money(amt) + '？改动会记入审计日志。')) {
        inp.value = old > 0 ? old.toFixed(2) : ''; return;
      }
      try {
        const r = await POST('bill.upsertItem', {room_id:Number(inp.dataset.room), period:inp.dataset.period, type:Number(inp.dataset.type), amount:amt});
        toast(tp + ' 已保存为 ¥' + money(amt) + (r.created ? '（新建账单）' : ''), 'ok');
        VIEWS.bills();
      } catch(e) { toast(e.message,'err'); inp.value = old > 0 ? old.toFixed(2) : ''; }
    };
    $$('#content [data-fee]').forEach(inp => {
      inp.onchange = () => { if (Math.abs(Number(inp.value || 0) - Number(inp.dataset.old || 0)) >= 0.001) saveFee(inp); };
      inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } };
    });
    $('#bp').onchange = e => { S.sub.bill.period = e.target.value; S.sub.bill.page = 1; VIEWS.bills(); };
    $('#bw').onkeydown = e => { if (e.key==='Enter'){ S.sub.bill.keyword = e.target.value.trim(); S.sub.bill.page=1; VIEWS.bills(); } };
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.billFilter = a => { S.sub.bill.status = a.status; S.sub.bill.page = 1; VIEWS.bills(); };
ACT.billPage = a => { S.sub.bill.page = a.page; VIEWS.bills(); };
ACT.billPayGroup = a => {
  openDlg({ title:'合并收款（房租+水电+其他）', body: formHTML([
    {k:'amount', label:'本次收款合计（元）', type:'number', step:'0.01', value:a.left, req:true},
    {k:'method', label:'收款方式', type:'select', value:1, options:[{v:1,t:'微信'},{v:2,t:'支付宝'},{v:3,t:'银行转账'},{v:4,t:'现金'}]},
    {k:'remark', label:'备注', value:'合并收款（房租+水电等）', full:true},
  ]) + '<div class="hint">该房间 ' + esc(a.period) + ' 应付合计 ¥' + money(a.left) + '；实收小于合计时按「房租→水→电→物业→其他」顺序冲抵，剩余继续挂账。</div>', okText:'确认收款', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { const r = await POST('bill.payGroup', {room_id:a.room_id, period:a.period, amount:f.amount, method:f.method, remark:f.remark});
      toast('已收 ¥' + money(r.paid) + '，冲抵 ' + r.count + ' 项','ok'); closeDlg(); VIEWS.bills(); }
    catch(e) { toast(e.message,'err'); }
  }});
};
ACT.billItems = async a => {
  const d = await GET('bill.list', {period:a.period, size:100});
  const items = d.list.filter(x => Number(x.room_id) === Number(a.room_id));
  const tp = {1:'房租',2:'水费',3:'电费',4:'物业费',5:'其他'};
  const st = s => ({0:'未收',1:'已收',2:'逾期',3:'已减免'}[s] || '');
  const rows = items.map(x => '<tr><td>' + tp[x.type] + '</td><td class="mono">' + esc(x.bill_no) + '</td>'
    + '<td>¥' + money(x.amount) + '</td><td>¥' + money(x.paid_amount) + '</td><td>' + st(x.status) + '</td>'
    + '<td class="op">' + (x.status !== 1 && x.status !== 3 ? '<a data-act="billPay" data-arg=\'{"id":' + x.id + ',"left":' + (Number(x.amount)-Number(x.paid_amount)).toFixed(2) + '}\'>收款</a>' : '')
    + (x.status !== 3 ? '<a data-act="billEditAmt" data-arg=\'{"id":' + x.id + ',"room_id":' + x.room_id + ',"period":"' + esc(x.period) + '","type":' + x.type + ',"amount":' + Number(x.amount).toFixed(2) + '}\'>改金额</a>' : '')
    + (x.status !== 1 ? '<a data-act="billDiscount" data-arg=\'{"id":' + x.id + ',"amount":' + x.amount + '}\'>减免</a>' : '')
    + (Number(x.declare_pending) > 0 ? '<a data-act="billDeclareOk" data-arg=\'{"id":' + x.id + ',"no":"' + esc(x.bill_no) + '"}\' style="color:#c8860b">确认到账</a>' : '')
    + (Number(x.paid_amount) > 0 ? '<a class="del" data-act="billRevoke" data-arg=\'{"id":' + x.id + ',"no":"' + esc(x.bill_no) + '"}\'>撤销收款</a>' : '')
    + '<a data-act="billPayments" data-arg=\'{"id":' + x.id + ',"no":"' + esc(x.bill_no) + '"}\'>流水</a></div></td></tr>').join('');
  const total = items.reduce((s,x) => s + Number(x.amount), 0), paid = items.reduce((s,x) => s + Number(x.paid_amount), 0);
  openDlg({ title:'账单明细 · ' + esc(a.period), wide:true, hideOk:true,
    body: '<table class="tbl"><thead><tr><th>项目</th><th>账单号</th><th>应收</th><th>已收</th><th>状态</th><th>操作</th></tr></thead><tbody>'
      + rows + '<tr style="background:#f7faf9"><td><b>合计</b></td><td></td><td><b>¥' + money(total) + '</b></td><td><b>¥' + money(paid) + '</b></td><td></td><td></td></tr>'
      + '</tbody></table>' });
};
ACT.billGenerate = async () => {
  if (!confirm('将为「' + S.sub.bill.period + '」所有在租合同生成租金账单，已存在的自动跳过。继续？')) return;
  try { const r = await POST('bill.generate', {period:S.sub.bill.period}); toast('生成 ' + r.created + ' 笔，跳过 ' + r.skipped + ' 笔','ok'); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
};
ACT.billRevoke = async a => {
  if (!confirm('撤销「' + (a.no || '') + '」的全部收款？撤销后账单回到未收状态，已收金额清零。')) return;
  try { await POST('bill.revoke', {id:a.id}); toast('已撤销收款','ok'); closeDlg(); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
};
ACT.billDeclareOk = async a => {
  if (!confirm('确认租客已到账「' + (a.no || '') + '」并销账？')) return;
  try { await POST('bill.declareConfirm', {id:a.id}); toast('已确认到账','ok'); closeDlg(); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
};
function qrBlock(ch, amount){
  if (!ch || !ch.enabled) return '';
  return '<div style="margin-top:10px;border:1px dashed var(--line);border-radius:10px;padding:10px;text-align:center;background:#fbfcfc">'
    + '<div class="hint" style="margin:0 0 6px">' + esc(ch.name) + '收款码 · 应付 ¥' + money(amount) + '</div>'
    + '<img src="' + esc(ch.qr) + '" data-prev="' + esc(ch.qr) + '" style="max-width:190px;max-height:190px;border-radius:8px;background:#fff">'
    + '<div class="muted" style="font-size:11.5px;margin-top:6px">租客扫码付款后，点下方「确认收款」登记到账</div></div>';
}
ACT.billPay = async a => {
  let ch = null;
  try { ch = await GET('pay.channels'); } catch(e) { ch = null; }
  openDlg({ title:'登记收款', wide:true, body: formHTML([
    {k:'amount', label:'收款金额（元）', type:'number', step:'0.01', value:a.left, req:true},
    {k:'method', label:'收款方式', type:'select', value:1, options:[{v:1,t:'微信'},{v:2,t:'支付宝'},{v:3,t:'银行转账'},{v:4,t:'现金'}]},
    {k:'remark', label:'备注', value:'', full:true},
  ]) + (ch ? qrBlock(ch.wx, a.left) + qrBlock(ch.alipay, a.left) : '')
    + '<div class="hint">应收欠款 ' + money(a.left) + ' 元；支持分次收款，收满自动结清。未配置收款码时可直接手工登记。</div>', okText:'确认收款', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('bill.pay', Object.assign({id:a.id}, f)); toast('收款已登记','ok'); closeDlg(); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
  }});
  setTimeout(initImgPrev, 0);
};
ACT.billDiscount = a => {
  openDlg({ title:'账单减免', body: formHTML([
    {k:'amount', label:'减免后应收金额（元）', type:'number', step:'0.01', value:a.amount, req:true},
  ]) + '<div class="hint">原应收 ¥' + money(a.amount) + '。减免操作会写入操作日志，便于事后审计。</div>', okText:'确认减免', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('bill.discount', {id:a.id, amount:f.amount}); toast('已更新','ok'); closeDlg(); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
  }});
};
ACT.billEditAmt = a => {
  const tp = {1:'房租',2:'水费',3:'电费',4:'物业费',5:'其他'}[a.type] || '费用';
  openDlg({ title:'修改金额 · ' + tp, body: formHTML([
    {k:'amount', label:'修改后金额（元，填 0 表示无此项）', type:'number', step:'0.01', value:a.amount, req:true},
    {k:'remark', label:'修改原因（记入审计日志）', value:'', full:true, ph:'如：抄表读错、物业费补收'},
  ]) + '<div class="hint">原金额 ¥' + money(a.amount) + '。同一房间同一账期同一项目只保留一条账单，修改立即影响合计与收款；如需改小到已收金额以下，请先撤销收款。</div>', okText:'保存修改', onOk: async () => {
    const f = readForm($('#dlgBody'));
    try { await POST('bill.upsertItem', {room_id:a.room_id, period:a.period, type:a.type, amount:f.amount, remark:f.remark});
      toast(tp + ' 已改为 ¥' + money(f.amount),'ok'); closeDlg(); VIEWS.bills(); }
    catch(e) { toast(e.message,'err'); }
  }});
};
ACT.billPayments = async a => {
  const d = await GET('bill.payments', {id:a.id});
  const sum = d.list.reduce((s,p) => s + Number(p.amount), 0);
  const rows = d.list.map(p => '<div class="mini-item"><span class="nm">' + esc(p.paid_at) + ' · ' + ['','微信','支付宝','银行转账','现金'][p.method] + ' · ' + esc(p.operator) + '</span>'
    + '<span class="money">¥' + money(p.amount) + '</span><span class="pill n">' + esc(p.remark||'') + '</span></div>').join('') || '<div class="empty">暂无收款流水</div>';
  openDlg({ title:'收款流水 · ' + esc(a.no), hideOk:true, body: '<div class="mini-list">' + rows + '</div>'
    + (sum > 0 ? '<div style="margin-top:14px"><button class="btn ghost" id="revPay">撤销全部收款（回退到未收）</button></div>' : '') });
  if (sum > 0) $('#revPay').onclick = () => ACT.billRevoke(a);
};
ACT.billDel = async a => {
  if (!confirm('删除该账单？删除后进回收站，可随时恢复。')) return;
  try { await POST('bill.remove', {id:a.id}); toast('已移入回收站','ok'); VIEWS.bills(); } catch(e) { toast(e.message,'err'); }
};
ACT.billImport = () => openImport({
  title:'批量导入账单', route:'bill.import', after:VIEWS.bills,
  tips:'房间必须已有合同才能挂账。费用类型填 租金/水费/电费/物业费/其他。账期格式 2026-11。同一房间同账期同类型重复会跳过。',
  cols:[{k:'building',t:'楼栋',sample:'悦景公寓'},{k:'room',t:'房号',sample:'1201',req:true},
        {k:'period',t:'账期',sample:'2026-11',req:true},{k:'type',t:'费用类型',sample:'租金',req:true},
        {k:'amount',t:'金额',sample:'3200',req:true},{k:'due_date',t:'应收日期',sample:'2026-11-05'},
        {k:'remark',t:'备注',sample:''}]
});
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
    S.sub.meter.kw = S.sub.meter.kw || '';
    const kw = S.sub.meter.kw.trim();
    const showList = kw ? d.list.filter(r => (r.building_name + r.code).toLowerCase().indexOf(kw.toLowerCase()) > -1) : d.list;
    box.innerHTML = '<div class="toolbar"><select class="inp" id="mb"><option value="">全部楼栋</option>'
      + bs.list.map(b => '<option value="' + b.id + '"' + (String(S.sub.meter.building_id)===String(b.id)?' selected':'') + '>' + esc(b.name) + '</option>').join('')
      + '</select><input class="inp" id="mp" type="month" value="' + esc(S.sub.meter.period) + '" style="min-width:130px">'
      + '<input class="inp" id="mk" placeholder="搜房号/楼栋" value="' + esc(S.sub.meter.kw) + '">'
      + '<span class="hint" style="margin:0">上月读数自动带入起数，填止数后保存即算费，并自动同步水/电金额到当期账单</span>'
      + '<div class="sp"></div><button class="btn ghost" data-act="meterSyncAll" data-arg=\'{}\'>同步本期水电到账单</button><button class="btn" data-act="meterBatch" data-arg=\'{}\'>保存全部已填行并出账</button></div>'
      + tableHTML(cols, showList, '没有需要抄表的房间');
    $('#mb').onchange = e => { S.sub.meter.building_id = e.target.value; VIEWS.meters(); };
    $('#mp').onchange = e => { S.sub.meter.period = e.target.value; VIEWS.meters(); };
    $('#mk').oninput = e => { S.sub.meter.kw = e.target.value; };
    $('#mk').onkeydown = e => { if (e.key === 'Enter') { S.sub.meter.kw = e.target.value; VIEWS.meters(); } };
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
    const r = await POST('meter.save', Object.assign({room_id:a.room_id, period:S.sub.meter.period, water_price:a.wp, elec_price:a.ep}, row));
    const sync2 = (r.bill_sync || []).filter(x => x.action === 'created' || x.action === 'updated').length;
    toast('已保存：水 ' + money(r.water_fee) + ' 元 / 电 ' + money(r.elec_fee) + ' 元' + (sync2 ? '，已同步 ' + sync2 + ' 项账单' : '，账单无变化'),'ok');
    VIEWS.meters();
  } catch(e) { toast(e.message,'err'); }
};
ACT.meterSyncAll = async () => {
  if (!confirm('把「' + S.sub.meter.period + '」已抄表的水电金额同步到账单？已存在的按最新抄表金额更新，改动会记入审计日志。')) return;
  try {
    const r = await POST('meter.sync', {period:S.sub.meter.period, building_id:S.sub.meter.building_id || 0});
    toast('同步完成：新建 ' + r.created + ' 项，更新 ' + r.updated + ' 项，无变化 ' + r.unchanged + ' 项', 'ok');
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
  if (!confirm('删除该公告？删除后进回收站，可随时恢复。')) return;
  try { await POST('notice.delete', {id:a.id}); toast('已移入回收站','ok'); VIEWS.notices(); } catch(e) { toast(e.message,'err'); }
};

/* ---------- 回收站 ---------- */
VIEWS.recycle = async () => {
  const box = $('#content');
  box.innerHTML = '<div class="empty">加载中…</div>';
  try {
    const d = await GET('recycle.list', {type:'all'});
    const groups = d.groups.map(g => {
      if (!g.list.length) return '<div class="card"><h3>' + esc(g.label) + ' <span class="tag-mini">0 条</span></h3><div class="empty" style="padding:14px">回收站是空的</div></div>';
      return '<div class="card"><h3>' + esc(g.label) + ' <span class="tag-mini">' + g.count + ' 条（最多显示 200）</span></h3>'
        + '<table class="tbl"><thead><tr><th>名称</th><th style="width:170px">删除时间</th><th style="width:170px">操作</th></tr></thead><tbody>'
        + g.list.map(r => '<tr><td>' + esc(r.name || ('#' + r.id)) + ' <span class="muted" style="font-size:12px">#' + r.id + '</span></td>'
          + '<td class="muted">' + esc(r.deleted_at) + '</td>'
          + '<td class="op"><a data-act="recycleRestore" data-arg=\'{"type":"' + g.type + '","id":' + r.id + '}\'>恢复</a>'
          + '<a class="del" data-act="recyclePurge" data-arg=\'{"type":"' + g.type + '","id":' + r.id + '}\'>彻底删除</a></td></tr>').join('')
        + '</tbody></table></div>';
    }).join('');
    box.innerHTML = '<div class="toolbar"><span class="hint" style="margin:0">删除 = 进回收站；恢复后可继续使用原数据。彻底删除不可逆。</span><div class="sp"></div>'
      + '<button class="btn" data-act="goto" data-arg=\'{"v":"recycle"}\'>刷新</button></div>' + groups;
  } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
};
ACT.recycleRestore = async a => {
  try { await POST('recycle.restore', {type:a.type, id:a.id}); toast('已恢复','ok'); VIEWS.recycle(); } catch(e) { toast(e.message,'err'); }
};
ACT.recyclePurge = async a => {
  if (!confirm('彻底删除后无法恢复，确定吗？')) return;
  try { await POST('recycle.purge', {type:a.type, id:a.id}); toast('已彻底删除','ok'); VIEWS.recycle(); } catch(e) { toast(e.message,'err'); }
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
  S.sub.sysUPage = S.sub.sysUPage || 1;
  const d = await GET('system.users', {page:S.sub.sysUPage, size:20, keyword:S.sub.sysU || ''});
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
    + tableHTML(cols, d.list, '暂无账号') + pagerHTML(d, 'sysUserPage');
  setTimeout(() => { const l = $('#bindMailLink'); if (l) l.onclick = e => { e.preventDefault(); bindEmailDialog(false); }; }, 0);
  const uw = $('#uw');
  if (uw) uw.onkeydown = e => { if (e.key === 'Enter') { S.sub.sysU = e.target.value.trim(); S.sub.sysUPage = 1; VIEWS.sysUsers(); } };
};
ACT.sysUserPage = a => { S.sub.sysUPage = a.page; VIEWS.sysUsers(); };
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
  if (!confirm('删除该账号？账号会进回收站（可恢复），在线会话立即失效。')) return;
  try { await POST('system.userDelete', {id:a.id}); toast('已移入回收站','ok'); VIEWS.sysUsers(); } catch(e) { toast(e.message,'err'); }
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
  let pwdInfo = { set:false, updated_at:'' };
  try { pwdInfo = await GET('system.idPwdInfo'); } catch(e) {}
  const cols = [
    {t:'参数键', k:'k'},
    {t:'当前值', f:r => '<div style="max-width:480px">' + esc(r.v) + '</div>'},
    {t:'说明', k:'remark'},
    {t:'操作', w:'80px', f:r => '<a data-act="configEdit" data-arg=\'{"k":"' + esc(r.k) + '"}\'>编辑</a>'}
  ];
  box.innerHTML = '<div class="card" style="margin-bottom:14px"><h3>证件查看密码 <span class="tag-mini">身份证照片必须输密码才能解密查看</span></h3>'
    + '<div style="font-size:13px;line-height:1.8">'
      + (pwdInfo.set
          ? '<span class="pill g">已设置</span> <span class="muted">最近更新：' + esc(pwdInfo.updated_at || '—') + '</span>'
          : '<span class="pill r">未设置</span> <span class="muted">未设置前，任何人都看不到身份证照片</span>')
    + '</div>'
    + '<div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap">'
      + '<input class="inp" id="idpwdNew" type="password" placeholder="新密码：8~20 位，含字母和数字" style="max-width:320px">'
      + '<button class="btn" id="idpwdSet">' + (pwdInfo.set ? '重置密码' : '设置密码') + '</button>'
    + '</div>'
    + '<div class="hint">查看身份证照片时每次都要输入该密码；忘记密码只能由管理员在这里重置，旧密码立即作废。设置/重置操作会写入审计日志，查看成功与密码错误也都会记录。</div></div>'
    + '<div class="card" style="margin-bottom:14px"><h3>微信 / 支付宝收款码 <span class="tag-mini">租客扫码支付，保留手工登记收款</span></h3>'
    + '<div style="display:flex;gap:18px;flex-wrap:wrap">'
      + qrSlot('pay_wx_qr', '微信收款码', d.list)
      + qrSlot('pay_ali_qr', '支付宝收款码', d.list)
    + '</div>'
    + '<div style="display:flex;gap:8px;align-items:center;margin-top:12px"><input class="inp" id="qrNote" placeholder="收款提示语（展示给租客）" style="max-width:420px" value="'
      + esc((d.list.find(x => x.k === 'pay_qr_note') || {}).v || '') + '"><button class="btn ghost" id="qrNoteSave">保存提示语</button></div>'
    + '<div class="hint">收款码只用图片，不经过第三方支付接口：租客扫码付款后上传凭证，你在账单里点「确认到账」即销账。要接微信/支付宝官方商户接口（自动回调销账），需要商户号 + API 密钥 + 回调域名，配好告诉我再接。</div></div>'
    + tableHTML(cols, d.list, '暂无参数')
    + '<div class="toolbar" style="margin-top:14px"><div class="sp"></div><button class="btn ghost" data-act="configEdit" data-arg=\'{}\'>+ 新增参数</button></div>';
  ['pay_wx_qr','pay_ali_qr'].forEach(k => {
    const inp = $('#qr_' + k);
    if (!inp) return;
    const pick = document.querySelector('[data-qrpick="' + k + '"]');
    if (pick) pick.onclick = () => inp.click();
    inp.onchange = async () => {
      const f = inp.files[0];
      if (!f) return;
      try {
        const u = await uploadMedia('image', f);
        await POST('system.config', {k:k, v:u});
        toast('收款码已保存','ok');
        VIEWS.sysConfig();
      } catch(e) { toast(e.message,'err'); }
      inp.value = '';
    };
  });
  const ns = $('#qrNoteSave');
  if (ns) ns.onclick = async () => {
    try { await POST('system.config', {k:'pay_qr_note', v:$('#qrNote').value.trim()}); toast('已保存','ok'); VIEWS.sysConfig(); }
    catch(e) { toast(e.message,'err'); }
  };
  const ips = $('#idpwdSet');
  if (ips) ips.onclick = async () => {
    const v = $('#idpwdNew').value.trim();
    if (v.length < 8 || v.length > 20) return toast('密码需 8~20 位','err');
    if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return toast('密码需同时包含字母和数字','err');
    if (!confirm((pwdInfo.set ? '重置' : '设置') + '证件查看密码？' + (pwdInfo.set ? '旧密码将立即失效。' : ''))) return;
    try { await POST('system.idPwdSet', {new_pwd:v}); toast('证件查看密码已' + (pwdInfo.set ? '重置' : '设置'),'ok'); VIEWS.sysConfig(); }
    catch(e) { toast(e.message,'err'); }
  };
};
function qrSlot(k, label, list){
  const v = (list.find(x => x.k === k) || {}).v || '';
  return '<div style="width:220px"><div style="font-weight:600;font-size:13px">' + label + '</div>'
    + (v
        ? '<img src="' + esc(v) + '" data-prev="' + esc(v) + '" style="width:120px;height:120px;object-fit:contain;border:1px solid var(--line);border-radius:8px;margin:8px 0;background:#fff">'
        : '<div class="muted" style="font-size:12px;margin:8px 0;height:120px;display:flex;align-items:center">未上传</div>')
    + '<div style="font-size:12px"><a data-qrpick="' + k + '" style="color:#0d7a5f;cursor:pointer">＋ 上传 / 更换</a>'
    + '<input type="file" accept="image/*" id="qr_' + k + '" hidden></div></div>';
}
ACT.configEdit = async a => {  openDlg({ title:'编辑参数', body: formHTML([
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
      // 未保存也能量：把当前表单值一并带上，后端用临时参数发信，不落库
      const f = readForm($('#mailForm'));
      f.email = $('#testTo').value.trim();
      const r = await POST('system.mailTest', f);
      toast('测试邮件已发送至 ' + r.to + (r.used_form ? '（用当前表单参数）' : ''), 'ok');
    } catch(e) { toast(e.message,'err'); }
    finally { btn.disabled = false; btn.textContent = '发送测试邮件'; }
  };
};

/* ---------- 合同模板 ---------- */
const TPL_KEYS = ['contract_no','tenant','tenant_phone','tenant_id','building','room','layout','address','rent','rent_cn',
  'deposit','pay_cycle','start_date','end_date','sign_date','today','bill_day','remark','landlord_name','landlord_phone','landlord_addr'];

function openPrint(html, style, title){
  const w = window.open('', '_blank');
  if (!w) { toast('弹窗被拦截，请允许本页使用弹窗','err'); return false; }
  w.document.open();
  w.document.write('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(title) + '</title>'
    + '<style>' + style
    + ' .pbar{position:fixed;right:24px;top:18px;z-index:9}'
    + ' .pbar button{padding:8px 16px;border:0;border-radius:6px;background:#0d7a5f;color:#fff;font-size:13px;cursor:pointer}'
    + ' @media print{.pbar{display:none} body{background:#fff}}</style></head><body>'
    + '<div class="pbar"><button onclick="window.print()">打印 / 另存 PDF</button></div>'
    + '<div class="wrap">' + html + '</div></body></html>');
  w.document.close();
  return true;
}

VIEWS.contractTpl = async () => {
  const box = $('#content');
  box.innerHTML = '<div class="empty">加载中…</div>';
  let d;
  try { d = await GET('system.tplList'); } catch(e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; return; }
  const cols = [
    {t:'模板名称', f:r => '<b>' + esc(r.name) + '</b>' + (r.is_default ? ' <span class="pill g">默认</span>' : '')},
    {t:'更新时间', f:r => '<span class="muted">' + esc(r.updated_at || '内置/未改过') + '</span>'},
    {t:'操作', w:'260px', f:r => '<div class="op">'
      + '<a data-act="tplEdit" data-arg=\'{"id":' + r.id + '}\'>编辑</a>'
      + '<a data-act="tplPreview" data-arg=\'{"id":' + r.id + '}\'>预览</a>'
      + (r.is_default ? '' : '<a data-act="tplDefault" data-arg=\'{"id":' + r.id + '}\'>设为默认</a>')
      + (r.is_default ? '' : '<a data-act="tplResetStd" data-arg=\'{"id":' + r.id + '}\'>恢复标准</a>')
      + (r.is_default ? '' : '<a class="del" data-act="tplDel" data-arg=\'{"id":' + r.id + '}\'>删除</a>')
      + '</div>'}
  ];
  box.innerHTML = '<div class="card" style="padding:14px 16px;margin-bottom:14px;font-size:13px;line-height:1.75">'
    + '<div><b>合同模板库</b>：新建合同时选「选模板打印」，这里选中的模板会套入真实数据生成可打印合同；签名处留白，双方用黑色签字笔手写，再拍照上传签字件。</div>'
    + '<div class="muted" style="margin-top:6px">占位符原样保留，生成时替换：'
    + TPL_KEYS.map(k => '<code class="ph">{{' + k + '}}</code>').join(' ') + '</div>'
    + '<div class="muted" style="margin-top:6px">「上传制式合同」的合同不占用模板，也不会显示打印按钮；两种方式同一房间同一时间段都只允许一份合同。</div></div>'
    + '<div class="toolbar"><button class="btn" data-act="tplNew" data-arg=\'{}\'>+ 新建模板</button>'
    + '<div class="sp"></div><span class="muted" style="font-size:12.5px">共 ' + d.list.length + ' 套模板</span></div>'
    + tableHTML(cols, d.list);
};
ACT.tplNew = () => tplEditor(0);
ACT.tplEdit = a => tplEditor(a.id);
ACT.tplPreview = async a => {
  try {
    const d = await GET('system.tplGet', {id:a.id});
    const r = await POST('system.contractTplPreview', {
      template: d.template, landlord_name: d.landlord_name,
      landlord_phone: d.landlord_phone, landlord_addr: d.landlord_addr
    });
    openPrint(r.html, r.style, '模板预览 · ' + d.name);
  } catch(e) { toast(e.message,'err'); }
};
ACT.tplDefault = async a => {
  if (!confirm('设为默认模板？新建合同时会默认选中它。')) return;
  try { await POST('system.tplSetDefault', {id:a.id}); toast('已设为默认模板','ok'); VIEWS.contractTpl(); } catch(e){ toast(e.message,'err'); }
};
ACT.tplResetStd = async a => {
  if (!confirm('把这套模板的内容恢复成内置标准版？（名称保留）')) return;
  try { await POST('system.tplResetDefault', {id:a.id}); toast('已恢复标准模板内容','ok'); VIEWS.contractTpl(); } catch(e){ toast(e.message,'err'); }
};
ACT.tplDel = async a => {
  if (!confirm('删除这套模板？已签合同的打印会回落到默认模板。')) return;
  try { await POST('system.tplDelete', {id:a.id}); toast('模板已删除','ok'); VIEWS.contractTpl(); } catch(e){ toast(e.message,'err'); }
};
async function tplEditor(id){
  let d = {id:0, name:'', template:'', landlord_name:'', landlord_phone:'', landlord_addr:''};
  if (id) { try { d = await GET('system.tplGet', {id:id}); } catch(e){ return toast(e.message,'err'); } }
  else { try { const r = await GET('system.tplGet', {id:0}); d.template = r.template; d.landlord_name = r.landlord_name; d.landlord_phone = r.landlord_phone; d.landlord_addr = r.landlord_addr; } catch(e){} d.name = '模板 ' + (new Date().toISOString().slice(5,10)); }
  openDlg({ title: id ? ('编辑模板 · ' + d.name) : '新建合同模板', wide:true, body: formHTML([
    {k:'name', label:'模板名称', value:d.name, req:true, ph:'如：标准住宅版 / 简版'},
    {k:'landlord_name', label:'甲方（出租方）姓名', value:d.landlord_name, ph:'张三'},
    {k:'landlord_phone', label:'甲方联系电话', value:d.landlord_phone, ph:'13900001111'},
    {k:'landlord_addr', label:'甲方联系地址', value:d.landlord_addr, ph:'选填，可用 {{landlord_addr}} 引用'},
    {k:'template', label:'合同模板（HTML，可写内联样式；签名处请留白）', type:'textarea', rows:22, value:d.template, full:true},
  ]), onOk: async () => {
    const f = readForm($('#dlgBody'));
    if (!f.name) return toast('请填写模板名称','err');
    if (!f.template) return toast('模板内容不能为空','err');
    try { await POST('system.tplSave', Object.assign({id: id || 0}, f)); toast('模板已保存','ok'); closeDlg(); VIEWS.contractTpl(); }
    catch(e){ toast(e.message,'err'); }
  }});
}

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
