'use strict';

const pocket = (() => {
  const byId = id => document.getElementById(id);
  const { zh } = activityLocale;
  document.documentElement.lang = zh ? 'zh-CN' : 'en';
  const t = (en, cn) => zh ? cn : en;
  const tabs = [...document.querySelectorAll('nav button')];
  const labels = [t('Garden', '小花园'), t('Inbox', '消息'), t('Activity', '记录'), t('Setup', '连接')];
  const buttons = [...document.querySelectorAll('[data-kind]')];
  const blooms = [
    ['Daisy','雏菊','#fffefa',8], ['Poppy','虞美人','#ff8f7e',4],
    ['Aster','紫菀','#b8a0f5',9], ['Cosmos','秋英','#fdb4d1',6],
    ['Sunflower','向日葵','#ffda52',11], ['Flax','亚麻花','#8cc5ff',5],
    ['Marigold','金盏花','#ffaa57',7]
  ];
  const prizes = [[1,'glasses','眼镜'],[2,'a cap','帽子'],[3,'headphones','耳机'],[5,'a scarf','围巾'],[7,'a crown','王冠']];
  const cosmetics = ['glasses', 'cap', 'headphones', 'scarf', 'crown'];
  const status = byId('companion-status');
  const svg = (tag, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  function draw(plant, i) {
    const [en,cn,color,count] = blooms[i];
    plant.replaceChildren();
    plant.setAttribute('aria-label', t(en,cn));
    for (let p=0; p<count; p++) {
      plant.append(svg('ellipse', {cx:0, cy:-8, rx:count < 6 ? 6.6 : 4, ry:7,
        fill:color, transform:'rotate(' + 360*p/count + ')'}));
    }
    plant.append(svg('circle',{r:5.5,fill:i===4?'#955337':'#ffc344'}));
  }
  let page;
  let timer;
  let showingBloom = false;
  let state;
  let albumCount;
  let lastArt;
  function navigate(target) {
    if (!tabs.some(b => b.dataset.page === target)) target = 'garden';
    if (target !== page) {
      clearTimeout(timer);
      showingBloom = false;
      status.textContent = '';
      window.scrollTo(0,0);
    }
    page = target;
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.page === page));
    byId('garden').hidden = page !== 'garden';
    byId('activity').hidden = page !== 'activity';
    for (const s of byId('companion').children) s.hidden = s.dataset.page !== page;
    // A generated command includes the user's token. Clear it on navigation.
    if (page !== 'setup') window.dispatchEvent(new Event('forget-command'));
  }
  tabs.forEach((b,i) => {
    b.firstChild.nodeValue = labels[i];
    b.onclick = () => navigate(b.dataset.page);
  });
  window.statsAPI.onPage(navigate);
  navigate(new URLSearchParams(location.search).get('page'));
  byId('customize').textContent = t('Customize', '装扮');
  byId('album-title').textContent = t('Flower collection', '我的花册');
  byId('daylight').textContent = t('POCKET GARDEN', '口袋花园');
  function report(text, kind = 'care') {
    // A care response can arrive on either side of the garden-change update.
    // Keep the bloom visible in both orders, but always surface failures.
    if (page !== 'garden' || (showingBloom && kind === 'care')) return;
    clearTimeout(timer);
    showingBloom = kind === 'bloom';
    status.textContent = text;
    timer = setTimeout(() => {
      showingBloom = false;
      if (status.textContent === text) status.textContent = '';
    }, showingBloom ? 6000 : 4000);
  }
  async function act(button, action) {
    if (!state || button.disabled) return;
    button.disabled = true;
    try {
      const result = await window.statsAPI.action(action);
      if (!result.ok) report(zh && action.type === 'toy'
        ? '等我空闲再玩吧。请先关闭免打扰和减少动态效果。'
        : t(result.error || 'Please try again', '操作失败，请稍后重试。'), 'error');
      else if (action.type === 'treat') report(result.message?.includes('+3') ? t('A happy nibble!  +3 affection','吃得好开心！亲密度 +3') : t('Still chewing…','还没吃完呢…'));
      else if (action.type === 'pet') report(t('A little pat for a little friend.','轻轻摸了摸小伙伴。'));
      if (action.type !== 'settings') window.dispatchEvent(new Event('care-refresh'));
    } catch (e) { report(t(e.message, '暂时无法操作，请稍后重试。'), 'error'); }
    finally { button.disabled = false; }
  }
  byId('customize').onclick = e => act(e.currentTarget, { type: 'settings' });
  for (const b of buttons) b.onclick = () => {
    const kind = b.dataset.kind;
    if (!state) return;
    if (kind === 'focus') return act(b, state.focus
      ? {type:'focusStop',endsAt:state.focus.endsAt} : {type:'focusStart'});
    return act(b, kind === 'play' ? {type:'toy', wantPlaying:!state.toy} : {type:kind});
  };
  function render(data) {
    const previous = state?.garden;
    state = data;
    const { care, blooms: n } = data.garden;
    const done = care.length >= 2;
    const flower = Math.max(0, n - Number(done)) % blooms.length;
    const [en,cn] = blooms[flower];
    const pet = data.petSkin;
    byId('pet-title').textContent = data.petName || (pet==='kitten' ? t('Kitten','小猫') : pet==='puppy' ? t('Puppy','小狗') : t('Little Sprout','小豆芽'));
    const bond = zh ? (data.affection>=100?'挚友':data.affection>=30?'亲密伙伴':data.affection>=10?'渐渐熟悉':'新朋友') : data.bond;
    byId('pet-title').title = byId('pet-title').textContent;
    byId('bond').textContent = bond + '  ·  ♥ ' + data.affection;
    for (const skin of ['puppy','kitten','slime']) byId(skin).setAttribute('visibility',skin===pet?'visible':'hidden');
    const awaiting = data.prompts.length;
    byId('waiting').textContent = awaiting ? ' ' + awaiting : '';
    byId('care-title').textContent = done ? t(en + ' in bloom',cn+'开啦') : t('Grow a ' + en.toLowerCase(),'种一朵'+cn);
    byId('steps').textContent = done ? t('Bloomed ✓','已开花 ✓') : Math.min(2,care.length) + ' / 2';
    const hint = done ? t('Flower #'+n+' bloomed. A new seed arrives tomorrow.', '第 '+n+' 朵花已开，明天会有新种子。')
      : care.length ? t('One more different activity and your flower opens.','再做一件不同的事，花就开了。')
      : t('Choose two different activities to grow today’s flower.','任选两种不同的互动，今天的花就会盛开。');
    // Avoid repeating the same live announcement on every background poll.
    if (byId('care-hint').textContent !== hint) byId('care-hint').textContent = hint;
    const art = [flower,Math.min(care.length,2)].join('-');
    if (art !== lastArt) {
      lastArt = art;
      byId('seed').setAttribute('visibility', care.length?'hidden':'visible');
      byId('sprout').setAttribute('visibility', care.length?'visible':'hidden');
      if (done) draw(byId('bloom'),flower);
      else byId('bloom').replaceChildren();
    }
    const names = [t('Pet','摸摸'), t('Treat','喂食'), data.toy ? t('Stop play','停下') : t('Play','玩耍'), data.focus ? t('Stop','结束') : t('Focus','专注')];
    buttons.forEach((button,i) => {
      const hit = care.includes(button.dataset.kind);
      button.classList.toggle('cared',hit);
      button.querySelector('span').textContent = names[i];
      button.setAttribute('aria-label',names[i]+(hit?t(' · done today',' · 今日已完成'):''));
    });
    const f = data.focus;
    byId('timer-detail').textContent = f ?
      (f.phase==='work'? t('Focusing','专注中') : t('Break','休息中')) + ' · ' + Math.max(0,Math.ceil((f.endsAt-Date.now())/60000)) + t(' min left. Stop ends the cycle.',' 分钟后结束，可随时停止循环。') :
      data.toy ? t('Move your cursor for 20 seconds and watch me follow!','移动鼠标，我会追着它跑 20 秒。') :
      t('Play for 20s or finish a ' + data.workMinutes + ' min focus block. Focus repeats with breaks.', '追逐鼠标 20 秒，或完成 '+data.workMinutes+' 分钟专注。专注和休息会循环。');
    if (albumCount !== n) {
      albumCount = n;
      const holder = byId('flowers');
      holder.replaceChildren();
      blooms.forEach(([en,cn],i) => {
        const el = svg('svg',{ viewBox:'-20 -20 40 40', role:'img' });
        draw(el,i);
        const title = svg('title',{});
        title.textContent = t(en,cn);
        el.append(title);
        if (i>=n) {
          el.classList.add('missing');
          el.setAttribute('aria-label',t(en+' · uncollected',cn+' · 未收集'));
        }
        holder.append(el);
      });
      byId('collected').textContent = n < 7 ? n+' / 7' : t(n+' blooms',n+' 朵');
    }
    const next = prizes.find(([count],i)=>count>n && !data.unlocked.includes(cosmetics[i]));
    const today = done && prizes.find(([count]) => count === n);
    if (done && previous && n === previous.blooms + 1) {
      const result = today
        ? t('Try '+today[1]+' in Customize.', '点「装扮」戴上'+today[2]+'。')
        : t('You’ve grown '+n+' flowers.', '这是你的第 '+n+' 朵花。');
      report(t(en+' bloomed! ', cn+'开啦！') + result, 'bloom');
    }
    const prompt = next ? t('Grow '+(next[0]-n)+' more '+(next[0]-n===1?'flower':'flowers')+' to unlock '+next[1]+'.',
      '再开 '+(next[0]-n)+' 朵花解锁'+next[2]+'。') :
      t('Your wardrobe is complete!', '所有装扮已集齐！');
    byId('reward').textContent = today ?
      t('Try '+today[1]+' in Customize. ', '点「装扮」戴上'+today[2]+'。') + prompt :
      prompt + (n < 7 ? t(' No streak required.', '无需连续签到。') : '');
    navigate(page);
  }
  return { render };
})();
