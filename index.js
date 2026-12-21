/* ============================================================
 * 万界快穿系统面板 v1.4.0 —— SillyTavern 扩展版
 * 由脚本版打包而来：正文零数据块，面板数据由副 API 读正文抽取。
 * 入口：屏幕右侧中部悬浮球（可拖拽）/ window.openWorldHopModal()
 * 不再写入任何正则；旧版自动登记的那条会在启动时自行清掉。
 * ============================================================ */
(function () {
  'use strict';
  function boot() {
    try {
      (function () {
        (function () {
          // ============================================================
          // 0. 幂等初始化：先清掉上一次注入的 DOM / 样式 / 监听
          // ============================================================
          function getHostWindow() {
            try {
              if (window.parent && window.parent.document && window.parent.document.querySelector('#send_textarea')) {
                return window.parent;
              }
              if (window.top && window.top.document && window.top.document.querySelector('#send_textarea')) {
                return window.top;
              }
            } catch (e) {}
            return window;
          }

          const hostWin = getHostWindow();
          const hostDoc = hostWin.document;
          const VER = '1.7.6';
          const STORAGE_KEY = 'st_wh_stardew_panel_v3';
          const LEGACY_KEY = 'st_wh_stardew_panel_v2';

          // 单例锁：脚本版与扩展版同时装时，只让先起来的那个干活，避免两套逻辑互抢 DOM/事件
          try {
            if (hostWin.__whPanelAlive && hostDoc.getElementById('st-wh-float-ball')) {
              console.warn('[万界快穿面板] 已有一个实例在运行，本次跳过。要切换版本请先卸载另一个。');
              return;
            }
            hostWin.__whPanelAlive = true;
          } catch (e) {}

          // 清理上一轮遗留
          try {
            if (hostWin.__stWhChoiceTimer) { clearInterval(hostWin.__stWhChoiceTimer); hostWin.__stWhChoiceTimer = null; }
            if (window.__stWhChoiceTimer) { clearInterval(window.__stWhChoiceTimer); window.__stWhChoiceTimer = null; }
            ['st-wh-modal-wrap', 'st-wh-float-ball', 'st-wh-pixel-toast', 'st-wh-mask-layer', 'st-wh-choice-bar', 'st-wh-av-layer'].forEach(function (id) {
              const old = hostDoc.getElementById(id);
              if (old && old.parentNode) old.parentNode.removeChild(old);
            });
            const oldStyle = hostDoc.getElementById('st-wh-stardew-styles');
            if (oldStyle && oldStyle.parentNode) oldStyle.parentNode.removeChild(oldStyle);
            if (hostWin.__whPanelCleanup) {
              try { hostWin.__whPanelCleanup(); } catch (e) {}
              hostWin.__whPanelCleanup = null;
            }
          } catch (e) {}

          // 统一登记 document 级监听，便于回收
          const docListeners = [];
          function onDoc(type, fn, opts) {
            hostDoc.addEventListener(type, fn, opts);
            docListeners.push([type, fn, opts]);
          }
          hostWin.__whPanelCleanup = function () {
            docListeners.forEach(function (item) {
              try { hostDoc.removeEventListener(item[0], item[1], item[2]); } catch (e) {}
            });
            docListeners.length = 0;
          };

          // ============================================================
          // 1. 默认状态
          // ============================================================
          function defaultPlayer() {
            return {
              avatar: '🧭',
              status: '原主世界·待机中',
              world: '暂未进入副本',
              mode: '模式A·双人同穿',
              relation: '原世界既定关系',
              coins: '800',
              scene: '原世界',
              // 抽取器报回来的「世界名」只当「此刻人在哪」这类地点词用，不参与「是否在副本里」的判定。
              place: '',
              npcs: '无',
              userMask: '（原世界身份）',
              charMask: '（原世界身份）',
              mainQuestTitle: '',
              mainQuestDesc: '',
              mainQuestProgress: '0',
              mainQuestReward: '0/100',
              desire: '',
                          // 原主执念的进度：每轮由抽取器自己判，玩家不参与。
              // 只走五档 0/25/50/75/100，满 100 才算达成；只许往上走，不许倒回。
              desirePct: '',         // '' 未判定 / 0 / 25 / 50 / 75 / 100
              desireDone: '',        // 由 desirePct 推出来：100 是 'yes'，其余是 ''
              desireWhy: '',         // 判定依据，必须指到正文里的具体事
              desireAt: -1,          // 在第几楼判定的
              desireBy: '',          // 谁判的（现在恒为 'api'；'user' 只留给旧存档）
              hp: '100',
              sp: '100',
              cond: '正常',
              date: '',
              subs: [],
              pool: [],
              sale: [],
              bag: [
                '新手礼包x1', '体力胶囊x1', '空置格', '空置格',
                '空置格', '空置格', '空置格', '空置格',
                '空置格', '空置格', '空置格', '空置格'
              ],
              lore: null,
              sys: { code: '001', persona: '毒舌' },
              cleared: [],
              npcList: [],
              inst: false,
              _lastWorld: '',
              mainQuestRewarded: false,
              limitedItems: [],
              round: 0,
              qseq: 0
            };
          }

          const DEFAULT_STATE = {
            ui: {
              showNativeBtn: true,
              showFloatBall: true,
              chatOnly: true,
              ballPos: { top: '32%', right: '0px', left: 'auto' },
              scanActionOnRefresh: true,
              albumOpen: false,
              navSeen: false,
              theme: 'purple'
            },
            player: defaultPlayer(),
            avatars: {},
              frames: {},
            // 随机禁选：一键随机时跳过这里列出的项
            compassBan: { world: [], relation: [], placement: [], genre: [] },
            flags: { bound: false },
            pending: [],
            choices: [],
            // 这一档「到底在不在副本里、在哪个副本」只由这里说了算：
            //   mode: 'home' | 'inst'
            //   world: 进副本那一刻定下的副本名，之后任何一轮正文都不许改名
            //   since: 定下这个决定的楼层，那一楼被删掉，这个决定就一起失效
            //   by: 'user' 手动开/结算；'legacy' 老存档迁移过来
            // 抽取器（副 API）只提供剧情文字，永远不能翻这个开关 —— 以前就是它在翻，
            // 于是「一步没走被判成在副本里、罗盘锁死」，而且删了楼还锁着。
            zone: { mode: 'home', world: '', since: -1, by: 'legacy' },
            // 玩家手改过的字段：{ 字段名: {v, at} }。改过的字段不再被自动抽取覆盖，直到他解锁。
            pins: {},
            sync: { lastIdx: -1, fails: 0, failFrom: -1, lastOkAt: 0, busy: false, log: [] },
            forum: { posts: [], buzz: 0 },
            api: { configs: [], activeId: '' }
          };

          const WORLDS_LIST = [
            { id: 'w01', icon: '🎞️', name: '十里洋场·民国风云', tag: '民国乱世' },
            { id: 'w02', icon: '📻', name: '岁月如歌·复古年代', tag: '七八十年代' },
            { id: 'w03', icon: '🌃', name: '维港夜色·九十年代港风', tag: '九十年代港城' },
            { id: 'w04', icon: '🏯', name: '凤阙龙章·古风权谋', tag: '朝堂权谋' },
            { id: 'w05', icon: '⚔️', name: '问道长生·东方修仙', tag: '修真界' },
            { id: 'w06', icon: '🍶', name: '快意恩仇·江湖武侠', tag: '武林侠客' },
            { id: 'w07', icon: '🌾', name: '桃源牧歌·悠闲种田', tag: '田园牧歌' },
            { id: 'w08', icon: '🚲', name: '盛夏蝉鸣·青春校园', tag: '青春校园' },
            { id: 'w09', icon: '🍸', name: '霓虹节拍·现代都市', tag: '都市精英' },
            { id: 'w10', icon: '🥂', name: '豪门夜宴·狗血恩怨', tag: '抓马豪门' },
            { id: 'w19', icon: '🔍', name: '雾港重案·刑侦悬疑', tag: '刑侦悬疑' },
            { id: 'w20', icon: '🎮', name: '峡谷之争·电竞职业', tag: '电竞职业' },
            { id: 'w11', icon: '🧟', name: '丧尸危机·末世求生', tag: '绝境求生' },
            { id: 'w12', icon: '🐾', name: '精神图景·哨兵向导', tag: '精神结合' },
            { id: 'w13', icon: '🦾', name: '霓虹义体·赛博朋克', tag: '赛博未来' },
            { id: 'w14', icon: '🚀', name: '信息素狂潮·星际ABO', tag: '帝国星海' },
            { id: 'w15', icon: '🐉', name: '剑与魔法·西方奇幻', tag: '剑与魔法' },
            { id: 'w16', icon: '🦇', name: '暗夜古堡·哥特血族', tag: '暗夜血族' },
            { id: 'w17', icon: '🚪', name: '猩红回廊·无限流副本', tag: '无限闯关' },
            { id: 'w18', icon: '👁️', name: '迷雾旧日·规则怪谈', tag: '理智排雷' },
            { id: 'w21', icon: '🐺', name: '兽世·万兽之原', tag: '兽人部落' },
            { id: 'w22', icon: '🎬', name: '镁光灯下·娱乐圈', tag: '番位与资本' },
            { id: 'w23', icon: '📺', name: '镜头之内·真人秀综艺', tag: '录制与投票' },
            { id: 'w24', icon: '🕯️', name: '夜半回声·现代灵异', tag: '都市怪谈' }
          ];

          const MODES_LIST = [
            { id: 'mA', name: '模式A·双人同穿', desc: '双方保留原世界完整记忆，各自披马甲，可分开行动再汇合' },
            { id: 'mB', name: '模式B·单人清醒', desc: '你保留记忆，对方是本世界的本土个体' },
            { id: 'mC', name: '模式C·双双洗牌', desc: '暂时封印旧记忆，沉浸式本土体验，特定节点解封' }
          ];

          const RELATIONS_LIST = [
            { id: 'r1', icon: '⚔️', name: '针锋相对的宿敌死对头' },
            { id: 'r2', icon: '💍', name: '各怀鬼胎的契约伴侣' },
            { id: 'r3', icon: '🎭', name: '狼狈为奸的同谋共犯' },
            { id: 'r4', icon: '💔', name: '久别重逢的破镜前任' },
            { id: 'r5', icon: '🗝️', name: '危险迷人的陌生人' }
          ];

          const PLACEMENTS_LIST = [
            { id: 'p1', icon: '🩸', name: '最大反派' },
            { id: 'p2', icon: '🛡️', name: '原主角阵营' },
            { id: 'p3', icon: '🥊', name: '挨打的炮灰配角' },
            { id: 'p4', icon: '👤', name: '路人背景板' },
            { id: 'p5', icon: '🧷', name: '反派的眼线' },
            { id: 'p6', icon: '🧹', name: '原主角的下属 / 上级 / 同事' },
            { id: 'p7', icon: '🌙', name: '原男主的白月光 / 暗恋对象' },
            { id: 'p8', icon: '✨', name: '原女主的白月光 / 暗恋对象' },
            { id: 'p9', icon: '💍', name: '原男主的妻子 / 未婚妻' },
            { id: 'p10', icon: '💔', name: '原男主的前妻 / 前任' },
            { id: 'p11', icon: '🐦', name: '原男主的情妇 / 金丝雀 / 白月光替身' }
          ];

          // 原作类型：这个副本的原世界本身是哪种文（取向 + 尺度），不是玩家自己的感情走向
          const GENRES_LIST = [
            { id: 'g1', icon: '🌾', name: '女无' },
            { id: 'g2', icon: '🗡️', name: '男无' },
            { id: 'g3', icon: '💗', name: '言情' },
            { id: 'g4', icon: '🌶️', name: 'po文' },
            { id: 'g5', icon: '👑', name: '女主后宫' },
            { id: 'g6', icon: '🤴', name: '男主后宫' },
            { id: 'g7', icon: '🌈', name: '耽美' },
            { id: 'g8', icon: '🌸', name: '海棠' },
            { id: 'g9', icon: '🌷', name: '百合' },
            { id: 'g10', icon: '🫂', name: '群像' },
            { id: 'g11', icon: '📖', name: '同人' },
            { id: 'g12', icon: '✏️', name: '自定义' }
          ];

          // 面板外观：只换一组 CSS 变量，不动结构
          const THEME_LIST = [
            { id: 'stone', name: '灰', desc: '雾灰·默认' },
            { id: 'purple', name: '紫', desc: '烟紫·安静' },
            { id: 'pink', name: '粉', desc: '山茶·温柔' }
          ];

          const PERSONAS = [
            { id: 'p1', name: '高冷', line: '> 【主线已发布。去做。】' },
            { id: 'p2', name: '腹黑', line: '> 【哦？你确定要接这个？也行，反正出事的是你。】' },
            { id: 'p3', name: '软萌', line: '> 【诶诶诶！这个委托看着好危险的样子，真的要接吗？】' },
            { id: 'p4', name: '毒舌', line: '> 【连门都找不着还想破案？先问问路吧，大侦探。】' }
          ];

          const SYSTEM_SHOP = [
            { id: 's1', icon: '⏳', name: '记忆唤醒怀表', price: '500', keyProp: true, desc: '模式B或C下使用，令对方浮现原世界或其他副本的记忆，可选持续一晚或永久融合。' },
            { id: 's2', icon: '💓', name: '跨界感官共鸣符', price: '400', keyProp: true, desc: '24小时内，双方在百米内可感知彼此的心跳、疼痛与强烈情绪波动。' },
            { id: 's3', icon: '🎁', name: '跨界补给盲盒', price: '120', box: true, desc: '付120星币拆一只。可能开出30～888星币，也可能开出体力胶囊。头奖888。' },
            { id: 's4', icon: '📡', name: '人脉雷达', price: '250', unlock: 'gps', desc: '永久接通人脉雷达：解锁关系、状态、所在地、动向四栏。没接之前这几栏一直是「未解锁」。' },
            { id: 's5', icon: '👑', name: '万人迷光环', price: '5000', once: 'halo', desc: '一次性买断，永久。戴上之后，每进一个新副本，人物册里每个人第一次露面，好感直接 +20（封顶 100）。同一个人只加一次，进了又出不重复算；伪主角不认这个。点击头像可以取下或重新戴上。' }
          ];

          // ============================================================
          // 2. 状态读写
          // ============================================================
          function readJSON(key) {
            try {
              const raw = hostWin.localStorage.getItem(key);
              return raw ? JSON.parse(raw) : null;
            } catch (e) { return null; }
          }

          function chatScope() {
            try {
              const ctx = getSTContext();
              if (ctx) {
                const meta = ctx.chatMetadata || {};
                const id = ctx.chatId || ctx.chat_id || ctx.chat_name || meta.chat_id || meta.chat_name || '';
                if (id) return String(id);
                const ch = ctx.chat;
                if (Array.isArray(ch) && ch.length) {
                  // 不再用消息条数做档位：条数每发一条就变，会把老存档读成空档
                  const first = String((ch[0] && (ch[0].mes || ch[0].message)) || '').slice(0, 40).replace(/\s+/g, '_');
                  const nm = ctx.name2 || ctx.characterName || 'x';
                  // 首楼还没正文时，first 是空串——那样这条键会变成 'chat-名-'，
                  // 于是所有"刚开、还没出正文"的档共用一个键，A 档的名册就被 B 档读到。
                  // 空正文就用首楼时间当区分，一条档一个。
                  const stamp = String((ch[0] && (ch[0].send_date || ch[0].extra && ch[0].extra.send_date)) || '').replace(/[^0-9]/g, '').slice(0, 14);
                  return 'chat-' + nm + '-' + (first || ('t' + stamp));
                }
                const nm = ctx.name2 || ctx.characterName || '';
                if (nm) return 'char-' + nm;
              }
            } catch (e) {}
            try {
              const el = hostDoc.getElementById('chat');
              if (el) {
                // 兜底：只在拿不到酒馆上下文时用。一旦定下就不再改，否则每发一条消息就换一个档位键，面板会看起来"随机清空"。
                if (!chatScope._fallback) chatScope._fallback = 'dom-' + (el.children.length || 0);
                return chatScope._fallback;
              }
            } catch (e) {}
            return '';
          }

          function chatKey(scope) { return STORAGE_KEY + '@' + (scope || 'nochat'); }
          const GLOBAL_KEY = STORAGE_KEY + '@global';

          function loadState(scope) {
            let out = JSON.parse(JSON.stringify(DEFAULT_STATE));
            out._scope = String(scope || '');
            let g = readJSON(GLOBAL_KEY) || readJSON(STORAGE_KEY) || readJSON(LEGACY_KEY);
            if (g) {
              out.ui = Object.assign({}, out.ui, g.ui || {});
              const gapi = g.api || g.apiConfigs;
              if (gapi && Array.isArray(gapi.configs)) out.api = gapi;
              const gav = g.avatar || (g.player && g.player.avatar);
              if (gav) out.player.avatar = gav;
              if (out.ui.ballPos && out.ui.ballPos.right === '24px' && out.ui.ballPos.top === '180px') {
                out.ui.ballPos = JSON.parse(JSON.stringify(DEFAULT_STATE.ui.ballPos));
              }
              if (out.ui.ballPos && out.ui.ballPos.right === '4px') out.ui.ballPos.right = '0px';
            }
            // 权威来源只有一处：localStorage 里按 chatId 分开的那把键。
            // chatMetadata 是同一个聊天文件里的备份，但它跟着"当前上下文"走，
            // 切档的瞬间可能还是上一档的对象——所以只在本地键缺失时兜底用，且必须档位对得上，
            // 对不上就当作不是这个档的，一个字都不读。
            let localData = out._scope ? readJSON(chatKey(out._scope)) : null;
            if (!localData) {
              try {
                const ctx = getSTContext();
                const meta = ctx && ctx.chatMetadata && ctx.chatMetadata.worldhop_panel;
                if (meta && typeof meta === 'object') {
                  if (meta.scope && out._scope && String(meta.scope) !== String(out._scope)) {
                    console.warn('[万界快穿面板] 聊天文件里的备份属于另一个档（' + meta.scope + ' ≠ ' + out._scope + '），已忽略，不读');
                  } else if (!meta.scope) {
                    console.warn('[万界快穿面板] 聊天文件里的备份没有档位标记（老版本写的），已忽略，不读');
                  } else {
                    localData = meta;
                  }
                }
              } catch (e) {}
            }
            out._loadedFromStorage = !!localData;
            if (localData) {
              const p = localData;
              const pl = p.player || {};
              out.player = Object.assign(out.player, pl);
              if (g && (g.avatar || (g.player && g.player.avatar))) {
                out.player.avatar = g.avatar || g.player.avatar;
              }
              if (!Array.isArray(out.player.subs)) out.player.subs = [];
              if (!Array.isArray(out.player.pool)) out.player.pool = [];
              if (!Array.isArray(out.player.sale)) out.player.sale = [];
              if (!Array.isArray(out.player.cleared)) out.player.cleared = [];
              if (!out.player.sys) out.player.sys = { code: '001', persona: '毒舌' };
              if (p.api && Array.isArray(p.api.configs) && !(out.api && Array.isArray(out.api.configs) && out.api.configs.length)) {
                out.api = p.api;
              }
              if (p.flags) out.flags = Object.assign({ bound: false }, p.flags);
              if (p.avatars && typeof p.avatars === 'object') out.avatars = Object.assign({}, p.avatars);
              if (p.frames && typeof p.frames === 'object') out.frames = Object.assign({}, p.frames);
              if (Array.isArray(p.pending)) out.pending = p.pending.slice(0, 24);
              if (p.forum && typeof p.forum === 'object') out.forum = Object.assign({ posts: [], buzz: 0 }, p.forum);
              if (Array.isArray(p.roster) && p.roster.length) out.roster = p.roster;
              if (Array.isArray(p.choices)) out.choices = p.choices.slice(0, 3);
              if (p.sync && typeof p.sync === 'object') {
                out.sync = Object.assign({ lastIdx: -1, fails: 0, failFrom: -1, lastOkAt: 0, busy: false }, p.sync);
                out.sync.busy = false;
              }
              if (p.special && typeof p.special === 'object') out.special = Object.assign({}, p.special);
              if (p.pins && typeof p.pins === 'object' && !Array.isArray(p.pins)) out.pins = Object.assign({}, p.pins);
              if (p.zone && typeof p.zone === 'object' && !Array.isArray(p.zone)) {
                out.zone = {
                  mode: (String(p.zone.mode) === 'inst' && p.zone.world) ? 'inst' : 'home',
                  world: String(p.zone.world || ''),
                  since: Number(p.zone.since) >= 0 ? Number(p.zone.since) : -1,
                  by: String(p.zone.by || 'legacy')
                };
              } else {
                // 老存档没有 zone：只认「状态位 + 进副本那一刻记下的世界名」这一对都成立的情况。
                // 只有状态位、没有世界名的那种，就是当年的误判，一律当主世界。
                const _aw = String(p.activeWorld || '').trim();
                const _pi = !!(p.player && p.player.inst === true);
                out.zone = (_pi && _aw)
                  ? { mode: 'inst', world: _aw, since: -1, by: 'legacy' }
                  : { mode: 'home', world: '', since: -1, by: 'legacy' };
              }
              if (p.affinityPaid && typeof p.affinityPaid === 'object') out.affinityPaid = Object.assign({}, p.affinityPaid);
              if (p.affinityPaidAt && typeof p.affinityPaidAt === 'object') out.affinityPaidAt = Object.assign({}, p.affinityPaidAt);
              if (p.affinityShown && typeof p.affinityShown === 'object') out.affinityShown = Object.assign({}, p.affinityShown);
              if (Array.isArray(p.cleared)) out.cleared = p.cleared.slice(0);
              if (p.loreAt && typeof p.loreAt === 'object') out.loreAt = Object.assign({}, p.loreAt);
              if (p.lockedMask && typeof p.lockedMask === 'object') out._lockedMask = Object.assign({}, p.lockedMask);
              if (p.worldAt && typeof p.worldAt === 'object') out.worldAt = Object.assign({}, p.worldAt);
              if (p.worldIndex && typeof p.worldIndex === 'object') out.worldIndex = Object.assign({}, p.worldIndex);
              // instOverride 已经废弃：它一旦写成 true 就会把「在副本里」永久钉死。
              // 老存档里读到也直接扔掉，不再迁移。
              if (p.activeWorld) out.activeWorld = String(p.activeWorld);
              if (p.homeWorld) out.homeWorld = String(p.homeWorld);
              if (p.pendingCast) out.pendingCast = p.pendingCast;
            }
            try { normalizeWorldIndex(out); } catch (e) {}
            if (!out.avatars || typeof out.avatars !== 'object') out.avatars = {};
            if (!out.frames || typeof out.frames !== 'object') out.frames = {};
            if (!out.compassBan || typeof out.compassBan !== 'object') out.compassBan = { world: [], relation: [], placement: [], genre: [] };
            if (!out.flags || typeof out.flags !== 'object') out.flags = { bound: false };
            // 老存档里的占位道具改名成真礼包
            try {
              if (out.player && Array.isArray(out.player.bag)) {
                out.player.bag = out.player.bag.map(function (x) {
                  return String(x || '').replace(/^新手欢迎贺卡.*$/, '新手礼包x1');
                });
              }
            } catch (e) {}
            return out;
          }

          let appState = loadState(chatScope());
          try { dropStaleForNewChat(); } catch (e) {}
          try { selfHealInstanceFlag(); } catch (e) {}
          try { migrateLegacyInstance(); } catch (e) {}

          // ============================================================
          // 1.5 「在不在副本里」的单一真相源
          // ------------------------------------------------------------
          // 只有三类事能改变它：
          //   ① 玩家在面板上点了「进入副本 / 结算脱离 / 其实我还没进」；
          //   ② 这个决定所在的那一楼被删掉了（决定本身也就不存在了）；
          //   ③ 老存档迁移。
          // 正文、抽取器、世界名匹配，一律不能改它。以前它们能改，所以「没进副本也被锁」。
          // ============================================================
          function ensureZone() {
            const z = appState.zone;
            if (!z || typeof z !== 'object' || Array.isArray(z)) {
              appState.zone = { mode: 'home', world: '', since: -1, by: 'legacy' };
            }
            const o = appState.zone;
            o.mode = (String(o.mode) === 'inst' && String(o.world || '').trim()) ? 'inst' : 'home';
            if (o.mode === 'home') o.world = '';
            o.world = String(o.world || '').trim();
            if (typeof o.since !== 'number' || isNaN(o.since)) o.since = -1;
            if (!o.by) o.by = 'legacy';
            // player.inst / player.world 只是投影，每次取用前对齐一次，不让两处各说各话
            const p = appState.player;
            if (p) {
              p.inst = (o.mode === 'inst');
              if (o.mode === 'inst') p.world = o.world;
              else if (!p.world || p.world === '原世界') p.world = '暂未进入副本';
            }
            return o;
          }

          // ============================================================
          // 老存档一次性迁移：1.3 及更早的「在副本里」，是抽取器猜的，不是玩家点的。
          // 这一版只认玩家动作，所以这种判定一律不采信 —— 但数据一点不丢：
          // 整份存进《那个世界》的分档里，回主世界；确实在副本里的话，
          // 人脉雷达页点一下「我在副本」，原样装回来。
          // ============================================================
          function migrateLegacyInstance() {
            try {
              const z = ensureZone();
              if (z.mode !== 'inst' || z.by !== 'legacy') return false;
              const w = String(z.world || '').trim();
              if (!w) return false;
              try { saveWorldSlice(w); } catch (e) {}
              z.mode = 'home';
              z.world = '';
              z.since = -1;
              z.by = 'user';
              appState.activeWorld = '';
              appState.pendingEnter = false;
              appState.pendingExit = false;
              try { clearInstanceData(appState.player); } catch (e) {}
              try { loadWorldSlice('__home'); } catch (e) {}
              appState.player._lastWorld = '';
              appState._legacyUnlocked = w;
              ensureZone();
              saveState();
              try { syncLoreInjection(); } catch (e) {}
              console.warn('[万界快穿面板] 旧存档的「在副本中」是上一版抽取器猜出来的，已切回主世界；' +
                '数据存在《' + w + '》分档里，确实在副本的话点「我在副本」可以原样回去');
              return true;
            } catch (e) { return false; }
          }

          function zoneMode() { return ensureZone().mode; }
          function zoneWorld() { return ensureZone().world; }

          // ============================================================
          // 1.6 手动锁：玩家自己改过的字段，自动抽取不许再盖
          // ------------------------------------------------------------
          // 以前面板上没有任何入口能改「世界/时间/身份/进度」，改了也会被下一轮抽回去，
          // 于是只能眼看着错的数字挂着。现在：改一次 = 锁一次，字段旁边出现 🔒，
          // 点 🔒 解开，才重新跟着正文走。
          // ============================================================
          function isPinned(field) {
            const box = appState.pins;
            return !!(box && typeof box === 'object' && box[String(field)]);
          }
          function setPin(field, v) {
            if (!appState.pins || typeof appState.pins !== 'object') appState.pins = {};
            appState.pins[String(field)] = { v: (v === undefined ? true : v), at: Date.now() };
          }
          function clearPin(field) {
            if (!appState.pins || typeof appState.pins !== 'object') return false;
            if (!appState.pins[String(field)]) return false;
            delete appState.pins[String(field)];
            return true;
          }

          // 进副本：玩家点的这一下就是决定，不等抽取器、不等世界名写对。
          function enterDungeon(name, opts) {
            opts = opts || {};
            const w = String(name || '').trim();
            if (!w) return false;
            const s = ensureSyncState();
            const z = ensureZone();
            const prevHome = z.mode === 'home';
            // 主世界那一份先存下来，回家时原样还回去
            if (prevHome) { try { saveWorldSlice('__home'); } catch (e) {} }
            z.mode = 'inst';
            z.world = w;
            // since 记的是「进副本之后落地的那一楼」，不是「进之前在看的最后一楼」。
            // 以前记的是后者：玩家删掉进副本的那几楼，最后一楼退回到进入之前的同一楼，
            // since 跟它相等，撤销条件（since > last）永远不成立，面板就赖在副本里。
            // 现在先留空，等第一楼副本正文真的读进来了再钉上；没钉上就说明还没落地，不许撤。
            z.since = -1;
            z.sinceVer = 2;
            // 先在「进副本时看到的最后一楼」上留个临时锚点：万一第一楼副本正文还没落地，
            // 玩家就把最后那楼删了，也能认出来「起点没了」，不至于傻等在副本里。
            z.enterAt = Number(s.lastIdx) >= 0 ? Number(s.lastIdx) : (function () {
              const all = chatSegments();
              return all.length ? all[all.length - 1].idx : -1;
            })();
            z.by = 'user';
            appState.activeWorld = w;
            appState.instOverride = undefined;
            appState.pendingEnter = false;
            appState.pendingExit = false;
            appState.holdState = false;
            ensureZone();
            // 这一刻的「进副本」是他点的，比任何旧快照都新；等副本第一楼落地再说。
            appState.zoneHold = true;
            try { worldIdOf(w, true); } catch (e) {}
            // 这个世界来过就把上次那份取回来，没来过就清干净，等开场那一轮重建
            let had = false;
            try { had = loadWorldSlice(w); } catch (e) { had = false; }
            if (!had) {
              const p = appState.player;
              p.npcList = [];
              p.subs = [];
              p.sale = [];
              p.scene = '';
              p.place = '';
              p.npcs = '无';
              p.userMask = '';
              p.userMaskTitle = '';
              p.charMask = '';
              p.charMaskTitle = '';
              p.mainQuestTitle = '';
              p.mainQuestDesc = '';
              p.mainQuestProgress = '0';
              p.mainQuestReward = '0/100';
              p.mainQuestRewarded = false;
              p.desire = '';
              p.affinityPaid = {};
              appState.affinityPaid = {};
              appState.affinityShown = {};
              appState._lockedMask = {};
              p._idLocked = false;
              p.lore = {};
              p.date = '';
              p.hp = '100';
              p.sp = '100';
              p.cond = '正常';
              appState.choices = [];
            }
            // 开副本那一刻由面板排好的人（名字/身份）先装进去，正文还没回来面板就不空
            try {
              const pc = appState.pendingCast;
              if (!had && pc && pc.me && pc.me.name) {
                const p = appState.player;
                p.userMask = pc.me.name;
                p.userMaskTitle = pc.me.title || '';
                if (pc.partner && pc.partner.name) { p.charMask = pc.partner.name; p.charMaskTitle = pc.partner.title || ''; }
                p._idLocked = true;
                appState.pendingCast = null;
              }
            } catch (e) {}
            saveState();
            try { syncLoreInjection(); } catch (e) {}
            try { renderAllViews(); } catch (e) {}
            return true;
          }

          // 结算脱离：同样是玩家的动作说了算。回到主世界那一份。
          // opts.discard：连这个副本的分档都不存（玩家说「其实我还没进」时用，别把假数据存进去）
          // opts.settle ：接下来那一轮 AI 写的是结算戏，那一轮抽到的剧情字段不许写进主世界
          function leaveDungeon(opts) {
            opts = opts || {};
            const z = ensureZone();
            const from = z.world;
            const s = ensureSyncState();
            const lastId = (function () {
              try { const all = chatSegments(); return all.length ? all[all.length - 1].idx : -1; } catch (e) { return -1; }
            })();
            if (from && !opts.discard) { try { saveWorldSlice(from); } catch (e) {} }
            z.mode = 'home';
            z.world = '';
            z.since = opts.keepSince ? z.since : -1;
            z.by = 'user';
            appState.activeWorld = '';
            appState.instOverride = undefined;
            appState.pendingEnter = false;
            appState.pendingExit = false;
            appState.holdState = false;
            if (opts.settle && lastId >= 0) appState.settleUntil = lastId;
            // 把钱和东西之外，唯一带得出副本的就是「执念了没」。离开的这一刻先记下来，
            // 之后模型写结算时 mergeCleared 会把这句话补进通关册。
            if (opts.settle && from) {
              try {
                appState.lastSettle = {
                  world: from,
                  desire: String(appState.player.desire || ''),
                  done: String(appState.player.desireDone || ''),
                  why: String(appState.player.desireWhy || '')
                };
                // 先落一条，免得模型这轮干脆不写通关册，执念就成了从来没判过
                mergeCleared([{ world: from, rank: '', note: '', title: '' }]);
              } catch (e) {}
            }
            try { clearInstanceData(appState.player); } catch (e) {}
            if (!opts.discard) { try { loadWorldSlice('__home'); } catch (e) {} }
            appState.player._lastWorld = '';
            ensureZone();
            appState.zoneHold = true;
            saveState();
            try { syncLoreInjection(); } catch (e) {}
            try { renderAllViews(); } catch (e) {}
            return true;
          }

          function addPending(text, tag) {
            if (!Array.isArray(appState.pending)) appState.pending = [];
            appState.pending.push({ tag: String(tag || ''), text: String(text), at: Date.now() });
            if (appState.pending.length > 24) appState.pending = appState.pending.slice(-24);
            // 挂上就走隐藏注入，玩家打下一个字的时候 AI 已经知道了，输入框不受任何影响
            try { injectPendingPrompt(); } catch (e) {}
          }

          function pendText(x) {
            if (x && typeof x === 'object') return String(x.text || '');
            return String(x || '');
          }

          function removePendingByTag(tag) {
            if (!tag || !Array.isArray(appState.pending)) return false;
            const before = appState.pending.length;
            appState.pending = appState.pending.filter(function (x) {
              return !(x && typeof x === 'object' && x.tag === tag);
            });
            return appState.pending.length !== before;
          }

          // 限时商品还剩多久：只认「剩余两小时」「剩余 30 分钟」「剩余三天」这类能算出数的说法
          function saleLeftMs(item) {
            const t = String((item && item.expire) || '');
            const m = t.match(/剩余?\s*(\d+)\s*(分钟|分|小时|时|天)/);
            if (!m) return null;
            const n = Number(m[1]);
            if (!n) return null;
            const unit = m[2];
            let ms = n * 60000;
            if (unit === '小时' || unit === '时') ms = n * 3600000;
            if (unit === '天') ms = n * 86400000;
            // 优先按世界时间算：上架时记下那一刻的正文日期，正文的日期一往前走，倒计时才跟着走
            const w0 = Number((item && item.bornWorld) || 0);
            let w1 = Number(appState._worldNow || 0);
            if (!w1) {
              w1 = worldStamp(appState.player && appState.player.date);
              if (w1) appState._worldNow = w1;
            }
            if (w0 && w1) return w0 + ms - w1;
            // 正文里一直读不出日期，才退回现实时间，别让货永远不过期
            const born = Number((item && item.bornAt) || 0);
            if (!born) return ms;
            return born + ms - Date.now();
          }
          function saleExpired(item) {
            const left = saleLeftMs(item);
            return left !== null && left <= 0;
          }
          // 倒计时按真实时间往下走，不念商品上架时写死的那句话
          function saleLabel(item) {
            const left = saleLeftMs(item);
            if (left === null) return String((item && item.expire) || '不限');
            if (left <= 0) return '已下架';
            const d = Math.floor(left / 86400000);
            const h = Math.floor((left % 86400000) / 3600000);
            const m = Math.floor((left % 3600000) / 60000);
            if (d > 0) return '剩余 ' + d + ' 天' + (h ? ' ' + h + ' 小时' : '');
            if (h > 0) return '剩余 ' + h + ' 小时' + (m ? ' ' + m + ' 分' : '');
            return '剩余 ' + Math.max(1, m) + ' 分钟';
          }
          // 到期的货直接从架上撤掉，腾出来的位置留给下一批
          function purgeExpiredSale(p) {
            if (!p || !Array.isArray(p.sale) || !p.sale.length) return false;
            const before = p.sale.length;
            p.sale = p.sale.filter(function (x) { return x && x.name && !saleExpired(x); });
            return p.sale.length !== before;
          }

          function coinsNum(v) {
            const raw = (v !== undefined && v !== null) ? v : (appState.player && appState.player.coins);
            return Math.max(0, parseInt(String(raw || '0').replace(/[^0-9-]/g, ''), 10) || 0);
          }

          function flashCoins() {
            const el = hostDoc.getElementById('st-wh-top-coins');
            if (!el) return;
            el.classList.remove('flash');
            void el.offsetWidth;
            el.classList.add('flash');
            setTimeout(function () { el.classList.remove('flash'); }, 700);
          }

          // 判断是否为关键常驻道具或需要当场触发的道具
          function isKeyPropItem(rawName) {
            const clean = String(rawName || '').replace(/x\d+$/i, '').trim();
            return /记忆唤醒怀表|跨界感官共鸣符/.test(clean);
          }

          function buyUnlock(item) {
            const flagKey = item && (item.unlock || item.once);
            if (!item || !flagKey) return;
            if (appState.flags && appState.flags[flagKey]) { showToast('已经开通过了'); return; }
            const cost = parseInt(String(item.price || '0').replace(/[^0-9]/g, ''), 10) || 0;
            const have = coinsNum();
            if (have < cost) { showToast('⚠️ 星币不够，还差 ' + (cost - have)); return; }
            const p = appState.player;
            p.coins = String(have - cost);
            if (!appState.flags) appState.flags = {};
            appState.flags[flagKey] = true;
            // 买断的东西到手就是默认戴上的，玩家嫌晃眼可以点掉
            if (item.once) appState.flags[flagKey + 'On'] = true;
            // 光环买下来就是一副头像框，到手直接挂上
            if (flagKey === 'halo') setFrameOf('__me__', 'halo');
            // 买道具/解锁是面板本地记账，正文里没有戏可演，绝不进后台注入
            saveState();
            renderAllViews();
            flashCoins();
            showToast(item.once ? ('✅ ' + item.name + ' 已到手，现在就戴上了') : ('✅ ' + item.name + ' 已开通，雷达四栏全部接入'));
          }

          // ============================================================
          // 跨界补给盲盒
          // ============================================================
          var BLIND_BOX_COST = 120;
          var BLIND_BOX_POOL = [
            { w: 24, type: 'coin', amount: 30, name: '30 星币', icon: '🪙' },
            { w: 22, type: 'coin', amount: 60, name: '60 星币', icon: '🪙' },
            { w: 26, type: 'coin', amount: 120, name: '120 星币', icon: '💰' },
            { w: 16, type: 'coin', amount: 200, name: '200 星币', icon: '💰' },
            { w: 7, type: 'coin', amount: 388, name: '388 星币', icon: '💎' },
            { w: 1, type: 'coin', amount: 888, name: '888 星币', icon: '👑' },
            { w: 2, type: 'item', bagName: '体力胶囊x1', label: '体力胶囊 ×1', icon: '💊' },
            { w: 2, type: 'item', bagName: '体力胶囊x2', label: '体力胶囊 ×2', icon: '💊' }
          ];

          function freeBagSlots() {
            const bag = Array.isArray(appState.player.bag) ? appState.player.bag : [];
            const out = [];
            for (let i = 0; i < bag.length; i++) {
              if (!bag[i] || bag[i] === '空置格') out.push(i);
            }
            return out;
          }

          function pickBlindBoxPrize() {
            const total = BLIND_BOX_POOL.reduce(function (s, x) { return s + x.w; }, 0);
            let r = Math.random() * total;
            for (let i = 0; i < BLIND_BOX_POOL.length; i++) {
              r -= BLIND_BOX_POOL[i].w;
              if (r <= 0) return BLIND_BOX_POOL[i];
            }
            return BLIND_BOX_POOL[0];
          }

          function openBlindBox() {
            if (appState._boxBusy) return;
            const p = appState.player;
            const have = coinsNum();
            if (have < BLIND_BOX_COST) {
              showToast('⚠️ 星币不够，还差 ' + (BLIND_BOX_COST - have));
              return;
            }
            appState._boxBusy = true;
            const prize = pickBlindBoxPrize();
            const free = freeBagSlots();
            const converted = (prize.type === 'item' && !free.length);
            let gained = 0;
            if (prize.type === 'coin') gained = prize.amount;
            else if (converted) gained = 0;
            p.coins = String(have - BLIND_BOX_COST + gained);
            if (prize.type === 'item' && !converted) p.bag[free[0]] = prize.bagName;

            let tick = 0;
            const roll = setInterval(function () {
              const tmp = BLIND_BOX_POOL[Math.floor(Math.random() * BLIND_BOX_POOL.length)];
              showToast(tmp.icon + ' ' + (tmp.name || tmp.label) + ' …');
              tick++;
              if (tick < 6) return;
              clearInterval(roll);
              let msg = '';
              if (prize.type === 'coin') {
                msg = prize.icon + ' 拆出 ' + prize.name + '！';
              } else if (converted) {
                msg = '🎁 拆出' + prize.label + '，行囊满了没地方放，这次白拆';
              } else {
                msg = '🎁 拆出' + prize.label + '，已放入行囊第 ' + (free[0] + 1) + ' 格';
              }
              showToast(msg);
              appState._boxBusy = false;
              saveState();
              renderAllViews();
              flashCoins();
            }, 135);
          }

          function buyLocal(name, price, fromSaleIdx, immediateUse) {
            const p = appState.player;
            const cost = parseInt(String(price || '0').replace(/[^0-9]/g, ''), 10) || 0;
            const have = coinsNum();
            if (cost > 0 && have < cost) { showToast('⚠️ 星币不够，还差 ' + (cost - have)); return; }
            // 先找同名可叠加的格子（满包时也要先走这条路），再找空格
            let slot = -1, stackAt = -1;
            if (!immediateUse) {
              for (let i = 0; i < p.bag.length; i++) {
                const mt0 = String(p.bag[i] || '').match(/^(.*?)x(\d+)$/i);
                if (mt0 && mt0[1] === name) { stackAt = i; break; }
              }
              for (let i = 0; i < p.bag.length; i++) {
                if (!p.bag[i] || p.bag[i] === '空置格') { slot = i; break; }
              }
              if (stackAt < 0 && slot < 0) { showToast('⚠️ 行囊满了，先清一格'); return; }
              if (stackAt >= 0) slot = stackAt;   // 叠加就用实际命中的那一格写文案
            }
            p.coins = String(have - cost);
            if (fromSaleIdx >= 0 && fromSaleIdx < p.sale.length) p.sale.splice(fromSaleIdx, 1);

            if (immediateUse) {
              saveState();
              renderAllViews();
              flashCoins();
              triggerKeyPropAction(name, cost, -1);
              return;
            }

            if (stackAt >= 0) {
              const mt = String(p.bag[stackAt] || '').match(/^(.*?)x(\d+)$/i);
              p.bag[stackAt] = mt[1] + 'x' + (parseInt(mt[2], 10) + 1);
              slot = stackAt;
            } else {
              p.bag[slot] = name + 'x1';
            }
            saveState();
            renderAllViews();
            flashCoins();
            showToast('✅ 已放进行囊：' + name);
          }

          // 触发关键道具或立即使用道具的AI当场演绎
          function triggerKeyPropAction(rawName, boughtCost, bagSlotIdx, watchOption) {
            const clean = String(rawName || '').replace(/x\d+$/i, '').trim();
            const p = appState.player;
            const costPrefix = bagSlotIdx >= 0 ? '[来源]: 行囊第 ' + (bagSlotIdx + 1) + ' 格\n' : '';

            if (/记忆唤醒怀表/.test(clean)) {
              if (!watchOption) {
                openWatchChoiceBar(clean, boughtCost, bagSlotIdx);
                return;
              }
              const modeDesc = watchOption === 'forever'
                ? '选择【永久融合记忆】，令对方彻底唤醒并融合原主世界或过往副本的全部记忆'
                : '选择【维持一晚记忆】，令对方在今夜浮现原主世界或过往副本的记忆';
              const cmd = '[使用道具]\n[名称]: 记忆唤醒怀表\n' + costPrefix + modeDesc + '\n[要演]: 怀表生效、对方记忆松动与浮现的反应';
              sendAndTriggerAI(cmd, true);
              return;
            }

            if (/跨界感官共鸣符/.test(clean)) {
              const cmd = '[使用道具]\n[名称]: 跨界感官共鸣符\n' + costPrefix + '[效果]: 24 小时内，百米内可清晰感知彼此的心跳、疼痛与强烈情绪波动\n[要演]: 共鸣符激活后双方的感官连接反应';
              sendAndTriggerAI(cmd, true);
              return;
            }

            const normalCmd = '[使用道具]\n[名称]: ' + clean + '\n' + costPrefix + '\n[要演]: 这个道具在当前场景里用下去的效果与周围人的反应';
            sendAndTriggerAI(normalCmd, true);
          }

          // 记忆唤醒怀表：面板内选择“维持一晚”还是“永久融合”
          function openWatchChoiceBar(cleanName, boughtCost, bagSlotIdx) {
            const box = hostDoc.getElementById('st-wh-keyprop-prompt');
            if (!box) {
              triggerKeyPropAction(cleanName, boughtCost, bagSlotIdx, 'night');
              return;
            }
            box.style.display = 'flex';
            box.innerHTML = '<div><strong>⏳ 记忆唤醒怀表已就绪：</strong>请选择唤醒记忆的持续方式（点击后直接发送并触发AI当场演绎）</div>' +
              '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">' +
              '<button type="button" class="st-wh-mini-btn" id="st-wh-watch-night">维持一晚（今夜浮现记忆）</button>' +
              '<button type="button" class="st-wh-mini-btn" style="background:var(--wh-text2);border-color:var(--wh-ink);" id="st-wh-watch-forever">永久融合（彻底觉醒记忆）</button>' +
              '<button type="button" class="st-wh-mini-btn gray" id="st-wh-watch-cancel">取消</button>' +
              '</div>';
            box.querySelector('#st-wh-watch-night').onclick = function () {
              box.style.display = 'none';
              if (bagSlotIdx >= 0) consumeBagSlot(bagSlotIdx);
              triggerKeyPropAction(cleanName, boughtCost, bagSlotIdx, 'night');
            };
            box.querySelector('#st-wh-watch-forever').onclick = function () {
              box.style.display = 'none';
              if (bagSlotIdx >= 0) consumeBagSlot(bagSlotIdx);
              triggerKeyPropAction(cleanName, boughtCost, bagSlotIdx, 'forever');
            };
            box.querySelector('#st-wh-watch-cancel').onclick = function () {
              box.style.display = 'none';
              // 从商城直接买的，钱已经扣了，取消就得退回来，别白扣
              if (boughtCost > 0) {
                const p = appState.player;
                p.coins = String(coinsNum(p.coins) + boughtCost);
                saveState();
                renderAllViews();
                if (typeof flashCoins === 'function') flashCoins();
                showToast('↩ 已取消，退还 ' + boughtCost + ' 星币');
              }
            };
          }

          function decrBagSlotVal(raw) {
            const s = String(raw || '').trim();
            const m = s.match(/^(.*?)x(\d+)$/i);
            if (m && parseInt(m[2], 10) > 1) return m[1] + 'x' + (parseInt(m[2], 10) - 1);
            return '空置格';
          }

          function consumeBagSlot(idx) {
            const p = appState.player;
            if (idx >= 0 && idx < p.bag.length) {
              p.bag[idx] = decrBagSlotVal(p.bag[idx]);
              saveState();
              renderAllViews();
            }
          }

          function useBagItem(idx, immediateTrigger) {
            const p = appState.player;
            const item = p.bag[idx];
            if (!item || item === '空置格') { showToast('这一格是空的'); return; }

            // 新手礼包：点开直接到账，不挂同步、不进剧情
            if (/新手礼包|新手欢迎贺卡/.test(item)) {
              const gain = 52;
              p.bag[idx] = decrBagSlotVal(item);
              p.coins = String(coinsNum() + gain);
              saveState();
              renderAllViews();
              flashCoins();
              showToast('🎁 新手礼包已拆开：+' + gain + ' 星币');
              return;
            }

            // 若是关键道具（如记忆唤醒怀表等）或玩家点击了“立即使用并触发剧情”
            if (immediateTrigger || isKeyPropItem(item)) {
              if (/记忆唤醒怀表/.test(item)) {
                openWatchChoiceBar(item, 0, idx);
                return;
              }
              p.bag[idx] = decrBagSlotVal(item);
              saveState();
              renderAllViews();
              triggerKeyPropAction(item, 0, idx);
              return;
            }

            // 静默消耗并挂载到后台
            p.bag[idx] = decrBagSlotVal(item);
            addPending('[使用道具]\n[名称]: ' + item + '\n[来源]: 行囊第 ' + (idx + 1) + ' 格\n[要演]: 这个道具用下去的效果与周围人的反应');
            saveState();
            renderAllViews();
            showToast('✅ 已静默使用：' + item + '（下一轮自动带上）');
          }


          // ============================================================
          // 面板变动一律走「隐藏上下文注入」：不填输入框、不冒充玩家说话、不动聊天记录
          // ============================================================
          // 面板变动是「下一步该让模型知道的既成事实」。它只在下一轮算数：
          // 那一轮要是生成失败（报错、断网），MESSAGE_RECEIVED 不触发，这条就一直挂着，
          // 等你换话题时模型突然来一句「你买了××」。所以给它一个寿命。
          const PENDING_TTL_MS = 15 * 60 * 1000;
          function freshPending() {
            const raw = Array.isArray(appState.pending) ? appState.pending : [];
            if (!raw.length) return raw;
            const now = Date.now();
            const keep = [];
            let dropped = 0;
            raw.forEach(function (x) {
              if (!x) return;
              const at = Number(x.at || 0);
              // 老存档里的条目没有时间戳：从这一刻开始算，不追着它算旧账
              if (!at) { x.at = now; keep.push(x); return; }
              if (now - at > PENDING_TTL_MS) { dropped += 1; return; }
              keep.push(x);
            });
            if (dropped) {
              appState.pending = keep;
              console.warn('[万界快穿面板] ' + dropped + ' 条面板变动超过 15 分钟没被吃掉，已作废（不再往下一轮里塞）');
              try { saveState(); } catch (e) {}
              try { uninjectPendingPrompt(); } catch (e) {}
            }
            return keep;
          }

          function injectPendingPrompt() {
            const list = freshPending();
            if (!list.length) { uninjectPendingPrompt(); return false; }
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (!th || typeof th.injectPrompt !== 'function') return false;
              th.injectPrompt({
                id: 'wh-pending',
                role: 'system',
                position: 'in_chat',
                depth: 2,
                should_scan: false,
                content: '【面板变动·后台事实】\n' + list.map(pendText).join('\n\n') +
                  '\n这些是玩家在面板上已经做完的事，当成已经发生的事实吸收进剧情，按需自然带过；' +
                  '不要求演的就当它已经过去了。不要复述方括号行，不要报星币数字，不要提到面板。'
              });
              return true;
            } catch (e) { return false; }
          }

          function uninjectPendingPrompt() {
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (th && typeof th.uninjectPrompt === 'function') th.uninjectPrompt('wh-pending');
            } catch (e) {}
          }



          // 001 吐槽气泡：点名字才出来，不占正文、不打扰剧情
          const SYS_LINES = {
            '毒舌': ['别磨蹭了。', '这步走得像个刚学会走路的人。', '我说过什么来着。', '行吧，至少没死。', '记着，你欠我一个世界。', '你确定我不是在替你收尸。'],
            '高冷': ['嗯。', '继续。', '别让我等。', '这不算什么本事。', '做完了再说。', '我看得见。'],
            '腹黑': ['有意思。', '你这一步，我记下了。', '要不要我提醒你上次也这么想？', '随便你，反正账在我这儿。', '再走一步看看。', '你比我以为的耐心。'],
            '软萌': ['宿主你还好吗？', '要不要歇一下呀。', '这次稳一点好不好。', '我看到啦，记下了。', '慢慢来，不急的。', '别硬撑嘛。']
          };
          let _bubbleTimer = null;
          function hideSysBubble() {
            const b = hostDoc.getElementById('st-wh-001-bubble');
            if (b) b.style.display = 'none';
            if (_bubbleTimer) { clearTimeout(_bubbleTimer); _bubbleTimer = null; }
          }
          // 气泡不走 CSS 写死的方位，实测再摆：
          // 优先名字右上方（那块地方最空，不压血条），右边塞不下就翻到左上方，
          // 上方也不够才落到名字下面。尾巴始终指着名字，不指空气。
          function placeSysBubble() {
            const b = hostDoc.getElementById('st-wh-001-bubble');
            const nm = hostDoc.getElementById('st-wh-home-name');
            if (!b || !nm || !nm.parentElement) return;
            const line = nm.parentElement;
            // 边界取整块内容区，不取卡片：卡片右边只剩窄窄一条，气泡挤在里面必然断成三行。
            // 允许它压出卡片、落在页面的空白上，这才是漫画里那种旁白框。
            const boundary = (nm.closest && (nm.closest('.st-wh-content') || nm.closest('.st-wh-pane'))) ||
                             (nm.closest && nm.closest('.st-wh-profile-card')) || line;
            const lineR = line.getBoundingClientRect();
            const nmR = nm.getBoundingClientRect();
            const bdR = boundary.getBoundingClientRect();
            const gap = 11;
            const roomRight = bdR.right - nmR.right - 6;
            const roomLeft = nmR.left - bdR.left - 8;
            const nameRight = nmR.right - lineR.left;
            const nameLeft = nmR.left - lineR.left;

            // 宽度先按可用空间收，再量高度：宁可窄一点多折一行，也不许顶出面板
            const wantW = Math.min(232, Math.max(roomRight, roomLeft, 150));
            b.style.maxWidth = Math.round(Math.max(120, wantW)) + 'px';
            const bw = b.offsetWidth, bh = b.offsetHeight;

            let left, tail, below = false;
            if (roomRight >= bw - 2) { left = nameRight + gap; tail = 'left'; }
            else if (roomLeft >= bw - 2) { left = nameLeft - bw - gap; tail = 'right'; }
            else {
              // 左右都不够：贴着右边界，尽可能往右铺开，尾巴落在名字那一侧
              left = bdR.width - bw - 6 - (lineR.left - bdR.left);
              tail = roomRight >= roomLeft ? 'left' : 'right';
            }
            const roomUp = nmR.top - bdR.top - 8;
            let top;
            if (roomUp >= bh + gap) top = (nmR.top - lineR.top) - bh - gap + 3;
            else { top = (nmR.bottom - lineR.top) + gap; below = true; }
            b.style.left = Math.round(left) + 'px';
            b.style.top = Math.round(top) + 'px';
            b.className = 'st-wh-001-bubble on tail-' + tail + (below ? ' below' : '');
          }

          function toggleSysBubble() {
            const b = hostDoc.getElementById('st-wh-001-bubble');
            const t = hostDoc.getElementById('st-wh-001-bubble-txt');
            if (!b || !t) return;
            if (b.style.display === 'block') { hideSysBubble(); return; }
            const p = appState.player;
            const persona = String((p.sys && p.sys.persona) || '毒舌');
            let line = String((p.sys && p.sys.sysLine) || '').trim();
            const fresh = appState.sysLineAt && (Date.now() - appState.sysLineAt < 1000 * 60 * 30);
            if (!line || !fresh) {
              const pool = SYS_LINES[persona] || SYS_LINES['毒舌'];
              const r = parseInt(p.round, 10) || 0;
              line = pool[r % pool.length];
            }
            t.textContent = line;
            b.style.visibility = 'hidden';
            b.style.display = 'block';
            placeSysBubble();
            b.style.visibility = 'visible';
            if (_bubbleTimer) clearTimeout(_bubbleTimer);
            _bubbleTimer = setTimeout(hideSysBubble, 5000);
          }

          // 人脉雷达双视图：地图 / 列表。默认地图，人多时列表更快
          function npcView() {
            const ui = appState.ui || (appState.ui = {});
            if (ui.npcView !== 'list' && ui.npcView !== 'map') ui.npcView = 'map';
            return ui.npcView;
          }
          function setNpcView(v) {
            const ui = appState.ui || (appState.ui = {});
            ui.npcView = (v === 'list') ? 'list' : 'map';
            try { saveState(); } catch (e) {}
            applyNpcView();
          }
          function applyNpcView() {
            const v = npcView();
            const m = hostDoc.getElementById('st-wh-npc-map');
            const l = hostDoc.getElementById('st-wh-npc-list');
            const bm = hostDoc.getElementById('st-wh-npc-view-map');
            const bl = hostDoc.getElementById('st-wh-npc-view-list');
            if (m) m.style.display = (v === 'map') ? 'block' : 'none';
            if (l) l.style.display = (v === 'map') ? 'none' : 'block';
            if (bm) bm.classList.toggle('on', v === 'map');
            if (bl) bl.classList.toggle('on', v === 'list');
          }

          function markBound() {
            if (appState.flags && appState.flags.bound) return;
            appState.flags = Object.assign({}, appState.flags, { bound: true });
            saveState();
            renderAllViews();
          }

          function saveState() {
            // 作用域护栏：切了聊天却还在往旧档写，会把 A 档的星币/行囊写进 B 档
            try {
              const _sc = String(chatScope() || '');
              if (_sc && appState._scope && _sc !== appState._scope) {
                console.warn('[万界快穿面板] 聊天已切换（' + appState._scope + ' → ' + _sc + '），这次写入已放弃');
                refreshScopeIfNeeded();
                return;
              }
            } catch (e) {}
            if (!appState._scope) appState._scope = String(chatScope() || '');
            try {
              hostWin.localStorage.setItem(GLOBAL_KEY, JSON.stringify({
                ui: appState.ui,
                api: appState.api,
                avatar: (appState.player && appState.player.avatar) || ''
              }));
            } catch (e) {}
            const payload = {
              scope: String(appState._scope || ''),
              player: appState.player,
              // 「在不在副本里」的唯一真相源。player.inst 只是它的投影，写盘前对着它纠正一次，
              // 免得两处不一致（以前就是两处各写各的，面板和注入互相打架）。
              zone: ensureZone(),
              pins: appState.pins || {},
              flags: appState.flags,
              avatars: appState.avatars || {},
              frames: appState.frames || {},
              compassBan: appState.compassBan || {},
              pending: appState.pending || [],
              // 论坛不进楼层快照：帖子是跨世界的独立版面，跟这一楼写了什么没关系。
              // 以前存了，删楼/对账就整份倒回去，玩家刚刷出来的帖子凭空消失。
              roster: Array.isArray(appState.roster) ? appState.roster : undefined,
              special: appState.special || {},
              choices: Array.isArray(appState.choices) ? appState.choices : [],
              // 这几本以前没进存档：重开浏览器就丢，等于好感付费记录、通关册、身份锁都不是这个档的。
              affinityPaid: appState.affinityPaid || {},
              affinityPaidAt: appState.affinityPaidAt || {},
              affinityShown: appState.affinityShown || {},
              cleared: Array.isArray(appState.cleared) ? appState.cleared : [],
              loreAt: appState.loreAt || {},
              lockedMask: appState._lockedMask || {},
              worldAt: appState.worldAt || {},
              worldIndex: appState.worldIndex || {},
              instOverride: (appState.instOverride === undefined ? null : appState.instOverride),
              activeWorld: appState.activeWorld || '',
              homeWorld: appState.homeWorld || '',
              pendingCast: appState.pendingCast || null,
              sync: Object.assign({ lastIdx: -1, fails: 0, failFrom: -1, lastOkAt: 0 }, appState.sync || {}, { busy: false })
            };
            try {
              if (appState._scope) {
                hostWin.localStorage.setItem(chatKey(appState._scope), JSON.stringify(payload));
              }
            } catch (e) {
              if (!appState._saveWarned) {
                appState._saveWarned = true;
                console.error('[万界快穿面板] 存档写入失败：', e);
                try { showToast('⚠️ 存档写不进本地存储（可能空间满了），这次改动重开后会丢'); } catch (e2) {}
              }
            }
            try {
              const ctx = getSTContext();
              if (ctx && typeof ctx.setChatMetadata === 'function') {
                ctx.setChatMetadata('worldhop_panel', JSON.parse(JSON.stringify(payload)));
                if (typeof ctx.saveMetadata === 'function') ctx.saveMetadata();
              }
            } catch (e) {}
          }

          // 只在「这个档从来没同步过」时把同步点推到最后一楼。
          // 已有存档的档绝对不能调：那等于把没抽成的段落全跳过，失败积压的正文就永久丢了。
          function initSyncCursor() {
            const all = chatSegments();
            const s = ensureSyncState();
            s.lastIdx = all.length ? all[all.length - 1].idx : -1;
            // 现有的正文一律记为「见过」，新档不该把前情全抽一遍重复记账
            s.seen = all.map(function (m) { return textSig(String(m.text || '')); }).filter(Boolean).slice(-80);
            s.fails = 0;
            s.failFrom = -1;
            s.busy = false;
            saveState();
          }
          // 判断「这个档是不是第一次装上」：lastIdx 还是初始 -1，且没有失败记录
          function isFreshScope() {
            const s = ensureSyncState();
            return !appState._loadedFromStorage && (Number(s.lastIdx) < 0);
          }
          function resetSyncCursorIfFresh() {
            if (!isFreshScope()) return false;
            initSyncCursor();
            return true;
          }

          // 新开的档是空的：聊天里一条面板快照都没有、楼层屈指可数。
          // 这种时候本地那个键里存的是上一档的残留（名册、星币、行囊全在），
          // 继承过来就会出现「新档一打开面板，名单里躺着上一个副本的人」。
          // 判据只认聊天本身，不看本地存了什么。
          function isBlankNewChat() {
            let ch = null;
            try { const ctx = getSTContext(); ch = ctx && ctx.chat; } catch (e) { ch = null; }
            // 扩展跑在 iframe 里时 ctx.chat 常是空快照，这时改用酒馆助手数楼层，
            // 两条通道都拿不到就当作"不是新档"，宁可不清理也不能乱清。
            if (!Array.isArray(ch) || !ch.length) {
              try {
                const th = hostWin.TavernHelper || window.TavernHelper;
                if (th && typeof th.getChatMessages === 'function') {
                  const msgs = th.getChatMessages('0-{{lastMessageId}}', { role: 'assistant' });
                  if (Array.isArray(msgs) && msgs.length) return msgs.length <= 1 && !msgs.some(function (m) { return m && String(m.message || '').trim().length > 40; });
                }
              } catch (e) {}
              return false;
            }
            if (ch.length > 2) return false;
            for (let i = 0; i < ch.length; i++) {
              const ex = ch[i] && ch[i].extra;
              if (ex && ex.wanjie) return false;
              // 楼层少不等于没内容：角色卡开场白、第一段正文都算。只要有一条真写了字，
              // 这档就不是空的，里面的东西不许丢。
              const t = String((ch[i] && (ch[i].mes || ch[i].message)) || '').replace(/\s+/g, '');
              if (t.length >= 20) return false;
            }
            return true;
          }

          function dropStaleForNewChat() {
            if (!appState || !appState._loadedFromStorage) return false;
            if (!isBlankNewChat()) return false;
            const keepUi = appState.ui, keepApi = appState.api;
            const keepAv = (appState.player && appState.player.avatar) || '';
            const fresh = JSON.parse(JSON.stringify(DEFAULT_STATE.player));
            if (keepAv) fresh.avatar = keepAv;
            appState.player = fresh;
            appState.avatars = {};
            appState.frames = {};
            appState.compassBan = { world: [], relation: [], placement: [], genre: [] };
            appState.pending = [];
            appState.choices = [];
            appState.roster = undefined;
            appState.forum = { posts: [], buzz: 0 };
            appState.holdState = false;
            appState._lockedMask = {};
            appState.ui = keepUi;
            appState.api = keepApi;
            appState.sync = { lastIdx: -1, fails: 0, failFrom: -1, lastOkAt: 0, busy: false, floorSig: {}, seen: [] };
            // 世界分档、通关册、好感账、指定角色、身份锁，也都是上一档的，一并丢掉。
            appState.loreAt = {};
            appState.worldAt = {};
            appState.worldIndex = {};
            appState.cleared = [];
            appState.affinityPaid = {};
            appState.affinityPaidAt = {};
            appState.affinityShown = {};
            appState.pendingCast = null;
            appState.activeWorld = '';
            appState.homeWorld = '';
            appState.zone = { mode: 'home', world: '', since: -1, by: 'legacy' };
            appState.pins = {};
            appState._loadedFromStorage = false;
            console.warn('[万界快穿面板] 这是刚开的档，本地残留的旧档状态整份丢弃（不继承名册/星币/行囊/楼层指纹）');
            try { saveState(); } catch (e) {}
            return true;
          }

          // 启动时对「在不在副本里」做一次自检，只查三件客观事实：
          //   ① zone 说在副本里，但没有副本名 —— 以前就是这么被误判锁死的，翻回主世界；
          //   ② 这个决定记在某一楼，而那一楼已经被删掉/回滚掉了 —— 决定跟着失效；
          //   ③ 老存档只有一个孤零零的 inst=true，没有任何副本痕迹 —— 当主世界。
          // 有副本名、有楼层锚点的一律不动，绝不因为「没抽到人」这种主观理由翻账。
          function selfHealInstanceFlag() {
            try {
              const z = ensureZone();
              if (z.mode !== 'inst') { ensureZone(); return false; }
              const p = appState.player;
              if (!z.world) {
                console.warn('[万界快穿面板] 状态说在副本里，但没有副本名，已纠正为主世界');
                z.mode = 'home'; z.world = ''; z.since = -1;
                ensureZone();
                try { saveState(); } catch (e) {}
                return true;
              }
              // 老存档（sinceVer 没有）的 since 记的是「进副本之前那最后一楼」，
              // 要 +1 才是「进副本之后第一楼」；不 +1 就永远差一楼，删了也撤不掉。
              const _sinceRaw = Number(z.since);
              const _at = (_sinceRaw >= 0)
                ? (_sinceRaw + (Number(z.sinceVer) === 2 ? 0 : 1))
                : ((Number(z.enterAt) >= 0) ? Number(z.enterAt) : -1);
              if (_at >= 0) {
                let last = -1, knownEmpty = false;
                try {
                  const all = chatSegments();
                  last = all.length ? all[all.length - 1].idx : -1;
                  // 只有「确实读到空聊天」才算空：读不到（iframe 快照为空、接口抽风）时
                  // 一律当作「不知道」，不许借这个机会把副本状态撤掉。
                  if (!all.length) {
                    const ctx0 = getSTContext();
                    knownEmpty = !!(ctx0 && Array.isArray(ctx0.chat) && ctx0.chat.length === 0);
                  }
                } catch (e) { last = -1; }
                if (knownEmpty || (last >= 0 && _at > last)) {
                  console.warn('[万界快穿面板] 「进入副本」记在第 ' + _at + ' 楼，这楼已经被删掉了，副本状态一并撤销');
                  z.mode = 'home'; z.world = ''; z.since = -1; z.enterAt = -1; z.sinceVer = 2;
                  // 命令游标也一起清：不然删完楼再敲一次 [进入新副本]，楼层号比旧游标小，
                  // 会被当成「这条命令已经办过」跳过，玩家怎么敲都进不去。
                  z.cmdAt = -1;
                  appState.activeWorld = '';
                  // 面板上留着的副本数据（人、世界概述、执念）也换回主世界那一份，
                  // 不然会变成「判定在主世界、页面还在讲副本」。主世界那份没存过就什么都不动。
                  try { loadWorldSlice('__home'); } catch (e) {}
                  ensureZone();
                  try { saveState(); } catch (e) {}
                  try { syncLoreInjection(); } catch (e) {}
                  return true;
                }
              }
              ensureZone();
              return false;
            } catch (e) { return false; }
          }

          function refreshScopeIfNeeded() {
            const sc = String(chatScope() || '');
            if (sc === appState._scope) return false;
            appState = loadState(sc);
            _clearedScanned = 0;
            _lastNativeVisible = null;
            try { dropStaleForNewChat(); } catch (e) {}
            try { selfHealInstanceFlag(); } catch (e) {}
            // 只有全新档才定同步点；有存档的档一律保留原游标（失败积压要能被补回来）
            try { resetSyncCursorIfFresh(); } catch (e) { console.warn('[万界快穿面板] 同步点初始化失败', e); }
            return true;
          }

          function getSTContext() {
            try {
              if (hostWin.SillyTavern && typeof hostWin.SillyTavern.getContext === 'function') {
                return hostWin.SillyTavern.getContext();
              }
            } catch (e) {}
            return null;
          }

          function getNames() {
            let user = '我';
            let char = '对方';
            try {
              const ctx = getSTContext();
              if (ctx) {
                if (ctx.name1) user = ctx.name1;
                if (ctx.name2) char = ctx.name2;
              }
              if (user === '我' && hostWin.name1) user = hostWin.name1;
              if (char === '对方' && hostWin.name2) char = hostWin.name2;
            } catch (e) {}
            return { user: user, char: char };
          }

          // ============================================================
          // 3. 从聊天原文解析面板数据
          // ============================================================
          function getMessages() {
            const list = [];
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (th && typeof th.getChatMessages === 'function') {
                let msgs = null;
                try { msgs = th.getChatMessages('0-{{lastMessageId}}', { role: 'assistant' }); } catch (e) { msgs = null; }
                if (!Array.isArray(msgs) || !msgs.length) {
                  try { msgs = th.getChatMessages('0-{{lastMessageId}}'); } catch (e) { msgs = null; }
                }
                if (Array.isArray(msgs)) {
                  msgs.forEach(function (m) {
                    const t = m.message || m.mes || '';
                    if (t && !m.is_user) list.push(String(t));
                  });
                }
              }
            } catch (e) {}
            if (!list.length) {
              try {
                const ctx = getSTContext();
                if (ctx && Array.isArray(ctx.chat)) {
                  ctx.chat.forEach(function (m) {
                    if (m && !m.is_user && m.mes) list.push(String(m.mes));
                  });
                }
              } catch (e) {}
            }
            if (!list.length) {
              try {
                hostDoc.querySelectorAll('#chat .mes').forEach(function (node) {
                  const isUser = node.getAttribute('is_user') === 'true' ||
                    (node.querySelector('.mes_block') && node.querySelector('.mes_block').classList.contains('user'));
                  if (isUser) return;
                  const txt = node.textContent || '';
                  if (txt.trim()) list.push(txt);
                });
              } catch (e) {}
            }
            return list;
          }


          // 支线状态统一成四档，模型写出别的词也归到这里，免得交付按钮认不得
          function normSubStatus(s) {
            const t = String(s || '').trim();
            if (!t) return '进行中';
            if (/已完成|已交付|已领奖|已结算/.test(t)) return '已完成';
            if (/可交付|待交付|可领奖|已达成/.test(t)) return '可交付';
            if (/作废|过期|失效|放弃|失败|错过|超时/.test(t)) return '已过期';
            return '进行中';
          }



          function mergeCleared(list) {
            if (!list || !list.length) return false;
            const p = appState.player;
            if (!Array.isArray(p.cleared)) p.cleared = [];
            let changed = false;
            list.forEach(function (item) {
              const name = String((item && item.world) || '').trim();
              if (!name || name === '暂未进入副本' || name === '原世界') return;
              const rank = String((item.rank) || '').trim().toUpperCase().slice(0, 2);
              let note = String((item.note) || '').trim();
              // 执念结论跟着这一趟的结算一起进册子。模型写结算时十次有八次不提执念，
              // 那就没人记得这个副本到底了没了一桩心事——所以由面板补一句。
              try {
                const ls = appState.lastSettle;
                if (ls && ls.world === name) {
                  const suf = ls.done === 'yes' ? '·执念已成' : (ls.done === 'no' ? '·执念未了' : '·执念未判定');
                  if (note.indexOf('执念') < 0) note = (note ? note + ' ' : '') + '执念：' + (ls.desire || '未明') + ' ' + suf;
                }
              } catch (e) {}
              const title = String((item.title) || '').trim();
              const exist = p.cleared.filter(function (x) { return x.world === name; })[0];
              if (exist) {
                if ((rank && exist.rank !== rank) || (note && exist.note !== note) || (title && exist.title !== title)) {
                  if (rank) exist.rank = rank;
                  if (note) exist.note = note;
                  if (title) exist.title = title;
                  changed = true;
                }
              } else {
                p.cleared.unshift({ world: name, rank: rank, note: note, title: title });
                changed = true;
              }
            });
            if (p.cleared.length > 30) p.cleared.length = 30;
            return changed;
          }

          let _clearedScanned = 0;

          // v0.5.0：正文里不再有数据块，这条「从正文抠面板」的老路径整体停用。
          // 存档本身就是真相（chatMetadata + localStorage），不需要再从聊天里重算；
          // 停用它也避免了旧消息里的老面板把副 API 抽出来的新数据覆盖回去。
          function syncDataFromChat() {
            return false;
          }

          // ============================================================
          // 4. 副 API
          // ============================================================
          function getActiveApi() {
            const api = appState.api;
            if (!api || !api.configs || !api.configs.length) return null;
            const id = api.activeId || api.configs[0].id;
            return api.configs.find(function (c) { return c.id === id; }) || api.configs[0];
          }

          function normalizeBase(base) {
            let b = String(base || '').trim().replace(/\/+$/, '');
            b = b.replace(/\/chat\/completions$/i, '');
            return b;
          }

          function callSecondaryAPI(messages, maxTokens, tempOverride) {
            const cfg = getActiveApi();
            if (!cfg || !cfg.base || !cfg.key || !cfg.model) {
              return Promise.reject(new Error('未配置副 API'));
            }
            const url = normalizeBase(cfg.base) + '/chat/completions';
            // 超时保护：模型卡住就自己断，别把面板永远挂成「处理中」
            let ctrl = null;
            let timer = null;
            try { ctrl = new AbortController(); } catch (e) { ctrl = null; }
            const timeoutMs = Math.max(15000, Number(cfg.timeout) || 90000);
            const opt = {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + cfg.key
              },
              body: JSON.stringify({
                model: cfg.model,
                messages: messages,
                temperature: (tempOverride !== undefined && tempOverride !== null && !isNaN(Number(tempOverride))) ? Number(tempOverride) : (cfg.temp !== undefined && cfg.temp !== null && String(cfg.temp).trim() !== '' && !isNaN(Number(cfg.temp)) ? Number(cfg.temp) : undefined),
                max_tokens: maxTokens || 900
              })
            };
            if (ctrl) opt.signal = ctrl.signal;
            const clearT = function () { if (timer) { clearTimeout(timer); timer = null; } };
            const raceAbort = new Promise(function (_, rej) {
              timer = setTimeout(function () {
                if (ctrl) { try { ctrl.abort(); } catch (e) {} }
                rej(new Error('副 API 超时（' + Math.round(timeoutMs / 1000) + 's），已自动断开'));
              }, timeoutMs);
            });
            return Promise.race([fetch(url, opt), raceAbort]).then(function (res) {
              if (!res.ok) throw new Error('HTTP ' + res.status);
              return res.json();
            }).then(function (json) {
              clearT();
              const cc = json && json.choices && json.choices[0];
              return (cc && (cc.message ? cc.message.content : cc.text)) || '';
            }).catch(function (err) {
              clearT();
              throw err;
            });
          }

          // 输出被截断时（返回长度到顶），JSON 会少几个右括号。
          // 这种不是「模型把话说散了」，是话没说完——能修就修，别让玩家白等一轮。
          function repairJson(s0) {
            const a = String(s0).indexOf('{');
            if (a < 0) return null;
            const body = String(s0).slice(a);
            const lasts = [];
            let p = body.lastIndexOf('}');
            while (p > 0 && lasts.length < 4) { lasts.push(p); p = body.lastIndexOf('}', p - 1); }
            const cands = lasts.map(function (i) { return body.slice(0, i + 1); });
            cands.push(body);
            for (let ci = 0; ci < cands.length; ci++) {
              const r = closeJson(cands[ci]);
              if (!r) continue;
              try { return JSON.parse(r); } catch (e) {}
            }
            return null;
          }

          function closeJson(x0) {
            let x = String(x0);
            // 奇数个引号 = 最后一段字符串没写完，砍掉这个残缺的键值
            const quotes = (x.match(/"/g) || []).length;
            if (quotes % 2 === 1) {
              const lastQ = x.lastIndexOf('"');
              x = x.slice(0, lastQ);
              x = x.replace(/[,:\s]+$/, '');
            }
            // 结尾悬空的逗号、冒号、半个键都要去掉
            x = x.replace(/[,:\s]+$/, '');
            const stack = [];
            let inStr = false, escOn = false;
            for (let i = 0; i < x.length; i++) {
              const c = x[i];
              if (inStr) {
                if (escOn) escOn = false;
                else if (c === '\\') escOn = true;
                else if (c === '"') inStr = false;
                continue;
              }
              if (c === '"') { inStr = true; continue; }
              if (c === '{' || c === '[') stack.push(c);
              else if (c === '}' || c === ']') stack.pop();
            }
            while (stack.length) {
              const top = stack.pop();
              x += (top === '{' ? '}' : ']');
            }
            return x;
          }

          function extractJson(text) {
            if (!text) return null;
            let t = String(text).replace(/```json/gi, '').replace(/```/g, '').trim();
            // 模型写长字段时最爱犯的两个毛病：数组/对象尾巴多一个逗号（,] ,}），
            // 以及字符串里直接吐真换行、制表符、控制字符。这两样都会让 JSON.parse 整份失败，
            // 一次就白抽一轮。先按最保守的方式洗一遍，再解。
            const tidy = function (raw) {
              return String(raw)
                .replace(/,\s*([}\]])/g, '$1')
                .replace(/[\r\n\t]/g, ' ')
                .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
            };
            const a = t.indexOf('{'), b = t.lastIndexOf('}');
            if (a >= 0 && b > a) {
              const raw = t.slice(a, b + 1);
              try { return JSON.parse(raw); } catch (e) {}
              try { return JSON.parse(tidy(raw)); } catch (e) {}
            }
            const c = t.indexOf('['), d = t.lastIndexOf(']');
            if (c >= 0 && d > c) {
              const raw = t.slice(c, d + 1);
              try { return JSON.parse(raw); } catch (e) {}
              try { return JSON.parse(tidy(raw)); } catch (e) {}
            }
            // 正着解不出来：大概率是被 max_tokens 截断了，试着补齐括号再解
            try {
              const r = repairJson(t);
              if (r) { console.warn('[万界快穿面板] 输出被截断，已补齐括号救回一份'); return r; }
            } catch (e) {}
            return null;
          }

          function buildContextText(limit) {
            const msgs = getMessages().slice(-(limit || 8));
            let out = msgs.map(function (m) {
              return String(m).replace(/<wh_panel>[\s\S]*?<\/wh_panel>/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);
            }).filter(Boolean).join('\n---\n');
            return out.slice(-4000);
          }

          const PANEL_JSON_SCHEMA = '{' +
            '"status":"状态（原主世界·待机中 / 副本探索中）","world":"副本名","mode":"记忆模式","relation":"宿命关系",' +
            '"coinDelta":"这一轮净收支的星币整数，收入为正、支出为负，正文没提就写 0（只报变动，不要报余额）","scene":"人在哪儿。城市加地点，最多带一栋楼，不写设施名、不写功能说明；超过 14 个字就砍","npcs":"同场的人，没有写无",' +
            '"userMask":"我方在这个世界的具体姓名，是人名不是场合身份","userMaskTitle":"我方在这个世界长期成立的身份，如「沈家二小姐」「沈氏继承人」；当场的座位、场合身份不算","charMask":"跟随穿越的那位在这个世界的具体姓名；正文没给名字就留空","charMaskTitle":"跟随穿越的那位在这个世界长期成立的身份；当场的「宾客」「来客」不算",' +
            '"hp":"生命 0~100 纯数字","sp":"体力 0~100 纯数字","cond":"身体状态，几个字（正常/轻伤/重伤/中毒/昏迷）",' +
            '"date":"世界内日期时刻原文，如 2024年10月01日 08:00","desire":"原主执念原句，没变就照抄上一次",' +
            '"desirePct":"原主执念的完成度，只能填 0、25、50、75、100 这五个数字之一，不带百分号；按正文里实际办成到哪一步来给（一点没动是 0，办成一小半 25，过半 50，还差最后一步 75，真办成了才 100）；这一轮看不出来就照抄上一次，不许猜","desireWhy":"判定依据，一句话，必须指出这一轮正文里的哪件事；没有依据就留空",' +
            '"mainQuestTitle":"主线标题","mainQuestDesc":"这几段的进展，一句话",' +
            '"deltas":[1,0,2],' +
            '"subs":[{"desc":"已接支线","status":"进行中/可交付/已完成/已过期","reward":"奖励","due":"截止，没变就原样照抄"}],' +
            '"sale":[{"name":"限时商品","price":"价格","expire":"剩余上架时间","desc":"效果"}],' +
            '"bag":["12个格子，空位写空置格"],' +
            '"lore":{"world":"世界概述 100~140字","fault":"病灶，不超过30字","end":"该变成什么样，不超过30字","zones":["这个世界的 6~8 个场域名，两个到五个字的词，如书房、庭院、商会、码头、城外"]},' +
            '"npcList":[{"name":"姓名","met":"1=已经照过面，0=只闻其名还没见人","tag":"伪主角/原主角/{{char}}，只能是这三个之一，分不清就留空","affinity":"好感 0~100 的整数；伪主角留空，其余人都要填","zone":"他在哪个场域，从 lore.zones 里选一个","role":"身份","state":"在场/离场/失联/死亡","location":"所在地","note":"一句话动向","persona":"脾性","want":"最想要什么","attitude":"对玩家立场","plan":"他接下来大概要干什么，从行为推得出","secret":"你察觉到、但没人说破的事，推不出就留空"}],' +
            '"sys":{"persona":"当前性格","sysLine":"001 看到这一轮最想吐槽的一句话，30字内，可以阴阳，可以空"},' +
            '"cleared":[{"world":"结算的副本名","rank":"S/A/B/C","note":"一句话结局","title":"称号"}],' +
            '"choices":[{"act":"此刻能做的具体事，不超过12字","dir":"一句方向，不超过16字"}]' +
          '};'

          // ============================================================
          // v0.5.0 · 副 API 自动同步
          // 主模型只写正文。每轮回复结束后，这里读「上次成功点之后」的新正文，
          // 交给副 API 抽成 JSON；正文里不再有任何数据块。
          // 失败不清空：同步点不前进，下一轮把漏掉的段一起补回来。
          // 气运进度按「逐段增量」返回，脚本逐条限幅 ±3 再累加。
          // ============================================================
          function ensureSyncState() {
            if (!appState.sync || typeof appState.sync !== 'object') {
              appState.sync = { lastIdx: -1, fails: 0, failFrom: -1, lastOkAt: 0, busy: false };
            }
            const s = appState.sync;
            if (typeof s.lastIdx !== 'number') s.lastIdx = -1;
            if (typeof s.fails !== 'number') s.fails = 0;
            if (typeof s.failFrom !== 'number') s.failFrom = -1;
            if (!Array.isArray(s.seen)) s.seen = [];
            if (!Array.isArray(s.log)) s.log = [];
            // 存档里带着 busy=true 一定是上次没跑完就退了（切页、断网、进程被杀）。
            // 页面刚起来的时候不可能有请求在跑，直接放锁，否则这个档以后再也不会自动抽。
            if (s.busy === true && !s.busyAt) { s.busy = false; }
            return s;
          }

          // 思维链、注释、样式脚本不参与抽取，也绝不进正文——有些预设会把推理写在注释里
          // 失败要能叫出名字。只说「同步失败」等于没说，既不知道该重试还是该改配置，
          // 也没法在体检里让人一眼看懂。这里按错误特征归类，每条配一句人话。
          function classifySyncError(err) {
            const m = String((err && err.message) || err || '');
            if (/^EMPTY/.test(m)) return { code: 'T-API-EMPTY', label: '返回是空的', hint: '模型没吐内容，多半是被内容过滤或接口挂了，重试一次通常就好' };
            if (/^NOTJSON/.test(m)) return { code: 'T-API-NOT-JSON', label: '返回不是 JSON', hint: '模型把话说散了，可以再点一次重读' };
            if (/超时/.test(m)) return { code: 'T-NET-TIMEOUT', label: '请求超时', hint: '网络慢或接口卡住，等一会再试' };
            if (/HTTP 429/.test(m)) return { code: 'T-HTTP-429', label: '被限流', hint: '请求太密，隔几分钟再来' };
            if (/HTTP 5\d\d/.test(m)) return { code: 'T-HTTP-5XX', label: '服务端出错', hint: '不是你的问题，接口那边挂了' };
            if (/HTTP 4\d\d/.test(m)) return { code: 'T-HTTP-4XX', label: '请求被拒', hint: '检查地址和密钥对不对' };
            if (/未配置/.test(m)) return { code: 'T-CONFIG', label: '副 API 没配好', hint: '先去设置里填地址、密钥、模型' };
            if (/context|token|too long|maximum|length/i.test(m)) return { code: 'T-API-LIMIT', label: '超出长度限制', hint: '这段太长，面板会先压一压再发' };
            if (/Failed to fetch|NetworkError|network|跨域/i.test(m)) return { code: 'T-NET-FAILED', label: '网络不通', hint: '地址连不上，或中转站不允许网页直连' };
            return { code: 'T-UNKNOWN', label: '未知错误', hint: '把体检日志发我' };
          }

          function stripThink(t) {
            let s = String(t || '');
            s = s.replace(/<!--[\s\S]*?-->/g, '');
            ['thinking', 'reasoning', 'thought', 'analysis'].forEach(function (tag) {
              s = s.replace(new RegExp('<' + tag + '[^>]*>[\\s\\S]*?<\\/' + tag + '>', 'gi'), '');
            });
            s = s.replace(/<style[\s\S]*?<\/style>/gi, '');
            s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
            // details 是「点一下展开」的折叠块，多半装着回忆、道具说明、旧设定。
            // 用户 12/16 定：整块剥掉，连壳带瓤一个字都不读——留着会在抽取里变成碎字。
            let guard = 0;
            while (/<details[\s\S]*?<\/details>/i.test(s) && guard++ < 20) {
              s = s.replace(/<details[^>]*>[\s\S]*?<\/details>/gi, '');
            }
            s = s.replace(/<\/?details[^>]*>/gi, '');
            return s;
          }

          // 日期直接从正文里抓，不依赖模型报。格式不写死，按序试、命中即停，同段取最后一个。
          // 马甲只留人名。「邵荆门（宾客）」里的「宾客」是当场身份，不是他在这个世界的名字，
          // 挂在面板上等于没填。括号里的场合词一律剥掉，剥空了就如实写未明。
          function cleanMask(x) {
            let t = String(x || '').trim();
            if (!t) return t;
            t = t.replace(/[（(]\s*(宾客|来客|客人|嘉宾|访客|同行者?|随行者?|随从|下属|秘书|助理|司机|保镖|侍者|侍从|代表|旁观者|路人)\s*[)）]/g, '').trim();
            return t;
          }

// 长得像不像时间。用来挡住模型把「卷2」「某处某某厅」「未记录」当日期回填。
          function looksLikeDate(t) {
            const s = String(t || '').trim();
            if (!s || s.length > 40) return false;
            if (/未记录|未知|不明|待定|无$/.test(s)) return false;
            return /(\d{1,4}\s*年|\d{1,2}\s*月\s*\d{1,2}\s*[日号]|\d{1,2}\s*[:：]\s*\d{2}|[一二三四五六七八九十两\d]{1,3}\s*[点时]|星期[一二三四五六日天]|周[一二三四五六日天]|第\s*\d+\s*[日天]|清晨|早晨|上午|中午|午后|下午|傍晚|黄昏|深夜|凌晨|夜里|夜幕)/.test(s);
          }

          function grabDate(t) {
            const s = String(t || '');
            const pats = [
              /【\s*时间\s*】\s*[：:]?\s*([^\n]{1,40})/g,
              /时间[：:][ \t]*([^\n]{1,40})/g,
              /(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号][^\n]{0,20})/g,
              /(\d{1,2}\s*月\s*\d{1,2}\s*[日号][^\n]{0,16})/g,
              /(\S{2,4}年\S{1,2}月\S{1,3}[^\n]{0,12})/g,
              /(第\s*\d+\s*[日天][^\n]{0,8})/g,
              /((?:清晨|早晨|上午|中午|午后|下午|傍晚|黄昏|深夜|凌晨|夜里)[^\n]{0,10}[一二三四五六七八九十两\d]{1,3}\s*[点时][^\n]{0,8})/g
            ];
            for (let i = 0; i < pats.length; i++) {
              const m = s.match(pats[i]);
              if (m && m.length) {
                let hit = String(m[m.length - 1]);
                hit = hit.replace(/^[【\[]?\s*时间\s*[】\]]?\s*[：:]?\s*/, '').trim().slice(0, 40);
                if (hit && hit.length >= 4 && looksLikeDate(hit)) return hit;
              }
            }
            return '';
          }

          // 把正文里的世界时间读成一个时间戳，限时货的倒计时挂在这上面走。
          // 现实里过多久跟副本没关系：一轮正文只给一个时刻，世界时间没往前走，倒计时就不动。
          function parseWorldTime(s) {
            const t = String(s || '');
            const d = t.match(/(\d{4})\s*[年\-\/.]\s*(\d{1,2})\s*[月\-\/.]\s*(\d{1,2})\s*[日号]?/);
            if (!d) return 0;
            let hh = -1, mm = 0;
            const tm = t.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
            if (tm) { hh = Number(tm[1]); mm = Number(tm[2]); }
            if (hh < 0) {
              if (/凌晨/.test(t)) hh = 3;
              else if (/清晨|早晨|早上|上午/.test(t)) hh = 8;
              else if (/中午|正午/.test(t)) hh = 12;
              else if (/午后|下午/.test(t)) hh = 15;
              else if (/傍晚|黄昏/.test(t)) hh = 18;
              else if (/晚上|夜里|夜晚|深夜/.test(t)) hh = 21;
              else hh = 0;
            }
            const v = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), hh, mm, 0, 0).getTime();
            return isNaN(v) ? 0 : v;
          }

          // 「三」「十七」这种写法也要能读成数
          function cn2num(s) {
            const map = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
            const t = String(s || '');
            if (!t) return NaN;
            if (t.length === 1) return map[t] === undefined ? NaN : map[t];
            if (t[0] === '十') return 10 + (map[t[1]] || 0);
            if (t[1] === '十') return (map[t[0]] || 0) * 10 + (map[t[2]] || 0);
            return NaN;
          }

          // 正文只写「第 N 天」「第三天」的时候也能算：按天累加，时段算当天的几点
          function parseWorldTimeRel(s) {
            const t = String(s || '');
            let dn = t.match(/第\s*(\d+)\s*[日天]/);
            let dayN = dn ? Number(dn[1]) : NaN;
            if (isNaN(dayN)) {
              const dz = t.match(/第\s*([一二三四五六七八九十]{1,3})\s*[日天]/);
              if (dz) dayN = cn2num(dz[1]);
            }
            if (isNaN(dayN)) return 0;
            const base = dayN * 86400000;
            let hh = 0, mm = 0;
            const tm = t.match(/(\d{1,2})\s*[:：]\s*(\d{2})/);
            if (tm) { hh = Number(tm[1]); mm = Number(tm[2]); }
            else if (/凌晨/.test(t)) hh = 3;
            else if (/清晨|早晨|早上|上午/.test(t)) hh = 8;
            else if (/中午|正午/.test(t)) hh = 12;
            else if (/午后|下午/.test(t)) hh = 15;
            else if (/傍晚|黄昏/.test(t)) hh = 18;
            else if (/晚上|夜里|夜晚|深夜/.test(t)) hh = 21;
            return base + hh * 3600000 + mm * 60000;
          }
          function worldStamp(s) { return parseWorldTime(s) || parseWorldTimeRel(s) || 0; }

          // 正文指纹：只认内容，不认楼层。
          // 楼层号会被摘要插件收走、被删楼、被重排，靠它判断「这段抽过没有」迟早失效；
          // 只要这段字还在桌面上，指纹就认得出是同一段。

          // 人物落地前的最后一道闸：tag 归一化
          function sanitizeNpc(n) {
            if (!n || !n.name) return n;
            const out = Object.assign({}, n);
            out.name = String(out.name).trim().slice(0, 20);
            delete out.bonds;     // 老存档里残留的牵绊字段，清掉
            delete out.romance;   // 「可攻略 / 不可攻略 / 可交好」这套分档已经取消，字段直接扔掉
            // met = 是否已经照过面。0 表示档案里有这个人，但玩家还没遇上，面板上只显示占位，不剧透
            out.met = (String(out.met) === '0' || out.met === 0) ? 0 : 1;
            // 不再按亲属/辈分拦截：册子收谁只看 tag，不看关系
            // tag 只有三个值。其余（配角、可攻略配角、旧档的「重要配角」）一律清空 ——
            // 「重要配角」这个档位由模型自己判，它分不清什么算重要，最后把父辈、管家、路人全标成重要配角。
            // 与其让它猜，不如只留三个它猜得准的：谁偷气运、谁是原男女主、谁跟着穿越。
            let t = String(out.tag || '').trim();
            if (t.indexOf('char') >= 0 || t.indexOf('搭档') >= 0) t = '{{char}}';
            else if (t.indexOf('伪') >= 0) t = '伪主角';
            else if (t.indexOf('原主角') >= 0) t = '原主角';
            else t = '';
            if (!t) { out.affinity = ''; out.tag = ''; return out; }
            out.tag = t;
            // 只有伪主角不给好感：他是要被压下去的人。其余人一律有好感，不再分类。
            if (t === '伪主角') { out.affinity = ''; return out; }
            let v = parseInt(out.affinity, 10);
            if (isNaN(v)) v = 0;
            out.affinity = String(Math.max(0, Math.min(100, v)));
            return out;
          }

          function textSig(t) {
            const s = String(t || '').replace(/\s+/g, '').slice(0, 400);
            let h = 5381;
            for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
            return (h >>> 0).toString(36) + ':' + s.length;
          }

          // 正文清洗只有这一份实现：抽取、指纹、回滚全都用它，免得三处各洗各的导致指纹对不上。
          function cleanSegText(t) {
            return stripThink(String(t || ''))
              .replace(/<wh_panel>[\s\S]*?<\/wh_panel>/gi, '')
              .replace(/\[WH_PANEL\][\s\S]*?\[\/WH_PANEL\]/gi, '')
              .replace(/^[ \t]*CHOICE[ \t]*[|｜].*$/gim, '')
              .trim();
          }

          function markSeenSig(sig) {
            const s = ensureSyncState();
            if (!sig) return;
            if (s.seen.indexOf(sig) < 0) s.seen.push(sig);
            if (s.seen.length > 80) s.seen = s.seen.slice(-80);
          }

          function pushSyncLog(rec) {
            try {
              const s = ensureSyncState();
              s.log.push(Object.assign({ at: Date.now() }, rec || {}));
              if (s.log.length > 8) s.log = s.log.slice(-8);
            } catch (e) {}
          }

          // 三个通道的 idx 语义不一样：酒馆助手给的是 message_id（只增不减），
          // 原生 ctx.chat 和 DOM 给的是数组下标。中途换通道（酒馆助手掉线、加载慢一秒），
          // 游标会停在新通道永远追不上的数上，之后就再也抽不到新楼——看起来就是「面板死了」。
          // 换通道时把游标压到当前最后一楼；已读过的正文有指纹库挡着，不会被重复抽。
          function alignCursorToChannel() {
            try {
              const prev = chatSegments._prevSrc;
              const now = chatSegments._src;
              if (!prev || prev === 'none' || !now || now === 'none' || prev === now) {
                chatSegments._prevSrc = now;
                return false;
              }
              const all = chatSegments._lastOut || [];
              if (!all.length) { chatSegments._prevSrc = now; return false; }
              const maxIdx = Number(all[all.length - 1].idx);
              const s = ensureSyncState();
              if (isNaN(maxIdx)) { chatSegments._prevSrc = now; return false; }
              if (Number(s.lastIdx) > maxIdx) {
                console.warn('[万界快穿面板] 正文通道 ' + prev + ' → ' + now + '，游标从第 ' + s.lastIdx +
                  ' 楼对齐到第 ' + maxIdx + ' 楼');
                s.lastIdx = maxIdx;
                // 两套下标不是一个坐标系：旧快照的楼层号在新通道里没有意义，
                // 留着只会让对账把状态一遍遍倒回旧坐标的某一楼（表现出来就是「一直不更新」）。
                // 清掉快照、留一份「从现在开始」，指纹库还留着，读过的正文不会被重复抽。
                s.floorSnap = {};
                s._snapFloor = -1;
                s._snapSig = '';
                s.orphan = false;
                try { saveState(); } catch (e) {}
                return true;
              }
              chatSegments._prevSrc = now;
              return false;
            } catch (e) { return false; }
          }

          function chatSegments() {
            const out = [];
            chatSegments._src = 'none';
            // 通道一：酒馆助手。扩展跑在 iframe 里，ctx.chat 常常是空快照，但 TavernHelper 一直可用，
            // 而且 message_id 天然单调递增，比数组下标更适合当同步游标。
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (th && typeof th.getChatMessages === 'function') {
                let msgs = null;
                try { msgs = th.getChatMessages('0-{{lastMessageId}}', { role: 'assistant' }); } catch (e) { msgs = null; }
                if (!Array.isArray(msgs) || !msgs.length) {
                  try { msgs = th.getChatMessages('0-{{lastMessageId}}'); } catch (e) { msgs = null; }
                }
                if (Array.isArray(msgs) && msgs.length) {
                  msgs.forEach(function (m) {
                    if (!m) return;
                    if (m.role && String(m.role) !== 'assistant') return;
                    if (m.is_user) return;
                    const t = String(m.message || m.mes || '');
                    if (!t.trim()) return;
                    const idx = Number(m.message_id);
                    if (isNaN(idx)) return;
                    out.push({ idx: idx, text: t });
                  });
                  if (out.length) {
                    chatSegments._src = 'TavernHelper';
                    chatSegments._lastOut = out;
                    alignCursorToChannel();
                    return out;
                  }
                }
              }
            } catch (e) {}
            // 通道二：酒馆原生 ctx.chat
            try {
              const ctx = getSTContext();
              if (ctx && Array.isArray(ctx.chat) && ctx.chat.length) {
                ctx.chat.forEach(function (m, i) {
                  if (!m || m.is_user) return;
                  const t = String(m.mes || '');
                  if (t.trim()) out.push({ idx: i, text: t });
                });
                if (out.length) {
                  chatSegments._src = 'ctx.chat';
                  chatSegments._lastOut = out;
                  alignCursorToChannel();
                  return out;
                }
              }
            } catch (e) {}
            // 通道三：DOM 兜底
            try {
              let i = -1;
              hostDoc.querySelectorAll('#chat .mes').forEach(function (node) {
                i += 1;
                const isUser = node.getAttribute('is_user') === 'true' ||
                  (node.querySelector('.mes_block') && node.querySelector('.mes_block').classList.contains('user'));
                if (isUser) return;
                const txt = (node.querySelector('.mes_text') || node).textContent || '';
                if (String(txt).trim()) out.push({ idx: i, text: String(txt) });
              });
              if (out.length) {
                chatSegments._src = 'DOM';
                chatSegments._lastOut = out;
                alignCursorToChannel();
              }
            } catch (e) {}
            return out;
          }

          // ==== 按楼层存快照：面板是「正文推出来的状态」，就必须能跟着楼层往回走 ====
          // 每抽完一楼，把这楼结束时的剧情向字段存一份。删楼之后，取「不超过当前最后一楼」的最近那份覆盖回来，
          // 就等于面板站回了那个时间点。玩家自己的资产（星币、行囊、头像、头像框、已买的货）不在里面，
          // 那是玩家在面板上做的事，不该被删楼冲掉。
          // 存的就是整个人物档：星币、行囊、货架、主线、人物册、世界概述全在里面。
          // 删楼等于撤销那段时间发生的一切，钱和东西当然也要跟着回去，只退人不退账等于没退。
          // 跟着一起存的还有几本挂在 appState 上的账（好感付账表、世界概述分档、通关册、选项），
          // 那些也是按楼累出来的。玩家自己上传的头像与头像框不算账，是素材，不回退。

          // ===== 楼层链 =====
          // 面板状态不能只存在扩展自己的存档里：楼层删了，存档不知道。
          // 所以每一轮的状态跟着「那一楼」一起存，并且带上一条哈希链——
          // 链上任何一楼被删或被改，它后面的链就全对不上，面板自动落到断点之前的那一份。
          // 这就是「内容跟着楼层走」的全部机关。
          function floorChain() {
            const ctx = getSTContext();
            if (!ctx || !Array.isArray(ctx.chat) || !ctx.chat.length) return null;
            let h = '0';
            const chain = [];
            ctx.chat.forEach(function (m, i) {
              const t = String((m && (m.mes || m.message)) || '');
              h = textSig(h + '|' + i + '|' + t);
              chain.push(h);
            });
            return { chain: chain, chat: ctx.chat, ctx: ctx };
          }

          // 存进 message.extra：跟着聊天文件走，删楼时一起消失
          function writeFloorSnapshot(idx, extra) {
            try {
              const fc = floorChain();
              if (!fc || !fc.chain[idx]) return false;
              const m = fc.chat[idx];
              if (!m) return false;
              if (!m.extra || typeof m.extra !== 'object') m.extra = {};
              // 必须深拷贝：存引用的话，之后状态一变，这一楼里躺着的也会跟着变，
              // 那就等于每楼存的都是「此刻」，永远对不上历史。
              const snap = JSON.parse(JSON.stringify(extra || {}));
              m.extra.wanjie = Object.assign({ v: 1, chain: fc.chain[idx] }, snap);
              if (typeof fc.ctx.saveChat === 'function') fc.ctx.saveChat();
              return true;
            } catch (e) { return false; }
          }

          function readFloorSnapshot(idx) {
            try {
              const fc = floorChain();
              if (!fc) return null;
              const m = fc.chat[idx];
              const ex = m && m.extra && m.extra.wanjie;
              if (!ex || ex.v !== 1) return null;
              return ex.chain === fc.chain[idx] ? ex : null;
            } catch (e) { return null; }
          }

          // 从最后一楼往回找：第一个「链还对得上」的快照，就是当前该显示的状态。
          // 玩家删掉中间任何一楼，那一楼之后的链全断，自动退到删除位置之前。
          function syncFromFloors() {
            try {
              // 玩家刚手改过：这一刻的状态是他定的，比任何旧快照都新。
              // 等下一轮同步把新状态写成新楼层之后，再解除，交给楼层链接管。
              if (appState.holdState) return false;
              const fc = floorChain();
              if (!fc) return false;
              for (let i = fc.chat.length - 1; i >= 0; i--) {
                const m = fc.chat[i];
                const ex = m && m.extra && m.extra.wanjie;
                if (!ex || ex.v !== 1 || !ex.p) continue;
                if (ex.chain !== fc.chain[i]) continue;
                // 以前只比「名册 + 星币」：删掉的那一楼如果只改过世界概述、委托、副本进度，
                // 这里会判成「没变化」直接跳过，那些信息就赖着不退。整份比对，一个字段都不放过。
                const cur = JSON.stringify(appState.player);
                const old = JSON.stringify(ex.p || {});
                const curShown = JSON.stringify(appState.affinityShown || {});
                const oldShown = JSON.stringify(ex.shown || {});
                const curLocked = JSON.stringify(appState._lockedMask || {});
                const oldLocked = JSON.stringify(ex.locked || {});
                const curZone = appState.zoneHold ? '' : JSON.stringify(appState.zone || {});
                const oldZone = appState.zoneHold ? '' : JSON.stringify(ex.zone || {});
                if (cur === old && curShown === oldShown && curLocked === oldLocked && curZone === oldZone) return false;
                Object.keys(appState.player).forEach(function (k) { delete appState.player[k]; });
                Object.assign(appState.player, ex.p);
                try { appState.affinityShown = ex.shown || {}; } catch (e) {}
                try { appState.affinityPaid = ex.paid || {}; } catch (e) {}
                try { appState.loreAt = ex.loreAt || appState.loreAt || {}; } catch (e) {}
                try { appState.cleared = Array.isArray(ex.cleared) ? ex.cleared : []; } catch (e) {}
                try { appState.choices = Array.isArray(ex.choices) ? ex.choices : []; } catch (e) {}
                try { if (ex.forum) appState.forum = ex.forum; } catch (e) {}
                try { appState._lockedMask = ex.locked || {}; } catch (e) {}
                // 这一楼当时在哪个世界，一起还回去：删掉进副本那几楼，判定就该退回主世界。
                // 玩家刚点了「进副本/回主世界」还没生成新一轮时（zoneHold），以他点的为准。
                if (ex.zone && typeof ex.zone === 'object' && !appState.zoneHold) {
                  try {
                    const _wasInst = zoneMode() === 'inst';
                    appState.zone = JSON.parse(JSON.stringify(ex.zone));
                    ensureZone();
                    if (_wasInst && zoneMode() === 'home') {
                      appState.activeWorld = '';
                      try { syncLoreInjection(); } catch (e) {}
                    }
                  } catch (e) {}
                }
                // 玩家手改过「我在不在副本里」：这一位以他为准，快照说了不算。
                // 不然每次重绘都把他刚解开的状态按回车里去。
                // 快照里的 inst 只是当时的投影，回放后再按 zone 对齐一次，
                // 不再让快照把「在不在副本里」顶回去。
                try { ensureZone(); } catch (e) {}
                return true;
              }
              return false;
            } catch (e) { return false; }
          }

          // 最近一条「链还对得上」的楼层快照里记下的世界名。
          // 判断「是不是换世界」要用它，而不是用上一轮抽到的字符串——
          // 抽取的名字常带噪声（「江城」写成「江城·云顶」），拿噪声比对就会误判成换世界，一误判就清场。
          function lastFloorWorld() {
            try {
              const fc = floorChain();
              if (!fc) return '';
              for (let i = fc.chat.length - 1; i >= 0; i--) {
                const m = fc.chat[i];
                const ex = m && m.extra && m.extra.wanjie;
                if (!ex || ex.v !== 1 || !ex.p) continue;
                if (ex.chain !== fc.chain[i]) continue;
                return String(ex.p.world || '');
              }
            } catch (e) {}
            return '';
          }

          function saveFloorSnap(idx, anchorSig) {
            try {
              const s = ensureSyncState();
              const n = Number(idx);
              if (isNaN(n) || n < 0) return;
              const box = (s.floorSnap && typeof s.floorSnap === 'object') ? s.floorSnap : (s.floorSnap = {});
              // 锚点必须是「清洗后的正文指纹」：和 collectNewSegments 判重用的是同一套，
              // 否则回滚时永远对不上，看上去就是「删了楼面板也不退」。
              let _sig = String(anchorSig || '');
              if (!_sig) {
                try {
                  const _m = chatSegments().filter(function (x) { return Number(x.idx) === n; })[0];
                  _sig = _m ? textSig(cleanSegText(_m.text)) : '';
                } catch (e) { _sig = ''; }
              }
              box[String(n)] = JSON.stringify({
                sig: _sig,
                p: appState.player,
                paid: appState.affinityPaid || {},
                shown: appState.affinityShown || {},
                loreAt: appState.loreAt || {},
                cleared: appState.cleared || [],
                choices: appState.choices || [],
                forum: appState.forum || null,
                // 这一楼当时在哪个世界，一起记下来。删楼回滚时「在不在副本里」
                // 必须跟着数据一起退，否则就会出现「数据退回主世界、判定还挂在副本」。
                zone: JSON.parse(JSON.stringify(ensureZone()))
              });
              s._snapFloor = n;
              // 记下「当前面板状态锚定在哪段正文上」。对账时看到同一个锚点就知道不用回滚，
              // 否则每次同步都会把自己刚存的那份再「恢复」一遍，白跑。
              s._snapSig = _sig;
              // 同一份状态也写进那一楼本身：楼层没了，它就跟着没了，面板自动回退
              try {
                writeFloorSnapshot(Number(n), {
                  p: appState.player,
                  shown: appState.affinityShown || {},
                  paid: appState.affinityPaid || {},
                  loreAt: appState.loreAt || {},
                  cleared: Array.isArray(appState.cleared) ? appState.cleared : [],
                  choices: Array.isArray(appState.choices) ? appState.choices : [],
                  forum: appState.forum || null,
                  zone: JSON.parse(JSON.stringify(ensureZone())),
                  // 身份锁不在 player 里。它不回退的话，人从册子上退回去了，
                  // 注入里【搭档】还顶着他的名字，模型下一轮又把人写回正文。
                  locked: appState._lockedMask || {}
                });
              } catch (e) {}
              const ks = Object.keys(box).map(Number).sort(function (a, b) { return a - b; });
              while (ks.length > 40) { try { delete box[String(ks.shift())]; } catch (e) {} }
            } catch (e) {}
          }

          // 回到「当前最后一楼」对应的那一份。找不到就返回 false，交给后面的名字核验兜底。
          function restoreToFloor(maxIdx) {
            try {
              const s = ensureSyncState();
              const box = s.floorSnap;
              if (!box) return false;
              let best = -1;
              Object.keys(box).forEach(function (k) {
                const n = Number(k);
                if (!isNaN(n) && n <= maxIdx && n > best) best = n;
              });
              if (best < 0) return false;
              if (best === Number(s._snapFloor) && best === Number(s.lastIdx)) return false;
              const o = JSON.parse(box[String(best)] || 'null');
              if (!o || !o.p) return false;
              // 整份换回去：多出来的键也要删掉，不然新增的字段会残留
              const p = appState.player;
              try {
                Object.keys(p).forEach(function (k) { delete p[k]; });
                Object.assign(p, o.p);
              } catch (e) { return false; }
              appState.affinityPaid = o.paid || {};
              appState.affinityShown = o.shown || {};
              appState.loreAt = o.loreAt || {};
              appState.cleared = o.cleared || [];
              appState.choices = o.choices || [];
              // 论坛不跟着楼层回滚（老快照里可能还带着 forum 字段，一律忽略）
              s._snapFloor = best;
              s.lastIdx = best;
              saveState();
              return true;
            } catch (e) { return false; }
          }

          // 面板是逐轮往前累加的，删楼它自己不会往回退。玩家删掉某个人出场的楼层之后，
          // 那个人还赖在册子上，说的还是已经不存在的剧情。这里补一次核验：
          // 只有真的删过楼才跑，只认名字全称，名字在当前正文里一句都找不到了才撤下。
          // 平时不跑——简称、代称满地都是，常驻核验会误伤。
          function pruneVanishedPeople() {
            const p = appState.player;
            if (!Array.isArray(p.npcList) || !p.npcList.length) return 0;
            let text = '';
            try {
              text = chatSegments().map(function (m) { return String(m.text || ''); }).join('\n');
            } catch (e) { return 0; }
            if (!text) return 0;
            const gone = [];
            // 马甲名字也在正文里核一遍：册子上没他，但【搭档】写着他的名，模型照样会把他写出来
            try {
              [['charMask', 'charMaskTitle'], ['userMask', 'userMaskTitle']].forEach(function (pair) {
                const nm = String(p[pair[0]] || '').trim();
                if (nm.length >= 2 && text.indexOf(nm) < 0) {
                  p[pair[0]] = ''; p[pair[1]] = '';
                  if (appState._lockedMask) {
                    Object.keys(appState._lockedMask).forEach(function (k) {
                      const v = appState._lockedMask[k];
                      if (!v) return;
                      if (v.ta === nm) { v.ta = ''; v.taTitle = ''; }
                      if (v.me === nm) { v.me = ''; v.meTitle = ''; }
                    });
                  }
                }
              });
            } catch (e) {}
            p.npcList = p.npcList.filter(function (n) {
              const nm = String((n && n.name) || '').trim();
              if (!nm) return false;
              if (nm.length < 2) return true;
              if (text.indexOf(nm) >= 0) return true;
              gone.push(nm);
              return false;
            });
            if (!gone.length) return 0;
            // 这里以前只清册子，不清「马甲」和「身份锁」，于是成了死循环：
            // 人从册子上撤了 → 注入里【搭档】还写着他的名字 → 模型下一轮又把他写回正文 →
            // 名字在正文里存在 → 核名判定他不该撤 → 永远删不掉。
            // 三个地方必须一起清，缺一个就白清。
            try {
              let _maskChanged = false;
              if (p.charMask && gone.indexOf(String(p.charMask)) >= 0) { p.charMask = ''; p.charMaskTitle = ''; _maskChanged = true; }
              if (p.userMask && gone.indexOf(String(p.userMask)) >= 0) { p.userMask = ''; p.userMaskTitle = ''; _maskChanged = true; }
              // 身份锁每轮会把名字原样写回去，锁表不清，上面清了也白清
              if (appState._lockedMask && typeof appState._lockedMask === 'object') {
                Object.keys(appState._lockedMask).forEach(function (k) {
                  const v = appState._lockedMask[k];
                  if (!v) return;
                  if (v.ta && gone.indexOf(String(v.ta)) >= 0) { v.ta = ''; v.taTitle = ''; _maskChanged = true; }
                  if (v.me && gone.indexOf(String(v.me)) >= 0) { v.me = ''; v.meTitle = ''; _maskChanged = true; }
                });
              }
              if (_maskChanged) { try { injectLore(); } catch (e) {} }
            } catch (e) {}
            gone.forEach(function (nm) {
              try { if (appState.affinityShown) delete appState.affinityShown[nm]; } catch (e) {}
              try { if (appState.affinityPaid) delete appState.affinityPaid[nm]; } catch (e) {}
              try { if (appState.avatars) delete appState.avatars[nm]; } catch (e) {}
              try { if (appState.frames) delete appState.frames[nm]; } catch (e) {}
            });
            saveState();
            // 这里以前会弹「已撤下正文里不存在的人」。它每次开面板都会跑，
            // 抓到的是上一档的残留也会报，玩家看到的就是一个不知从哪冒出来的弹窗。
            // 撤人照撤，只是不再跳出来说话。
            console.warn('[万界快穿面板] 撤下正文里不存在的人：' + gone.join('、'));
            return gone.length;
          }

          // 每一楼都留一份正文指纹。同步一次就把当前所有楼层记下来，
          // 下一次再对：哪一楼没了、哪一楼被改了，一个都跑不掉。
          // 只看条数是不够的——删掉中间一楼，条数不变、游标也不越界。
          // 光按名字在全文里找也不够——删了那楼，这个人照样会在别人的台词里被提起。
          // 唯一靠得住的是「这一楼还是不是原来那一楼」。
          // 老册子里的人没有楼层锚点，删楼撤不动他们。补齐一次：
          // 锚点取「他这个名字在当前正文里第一次出现的那一楼」。
          function migrateSinceIdx() {
            const p = appState.player;
            if (!Array.isArray(p.npcList) || !p.npcList.length) return 0;
            const need = p.npcList.filter(function (n) { return n && n.name && n.sinceIdx === undefined; });
            if (!need.length) return 0;
            let all = [];
            try { all = chatSegments(); } catch (e) { return 0; }
            let n2 = 0;
            need.forEach(function (n) {
              const nm = String(n.name);
              for (let i = 0; i < all.length; i++) {
                if (String(all[i].text || '').indexOf(nm) >= 0) { n.sinceIdx = Number(all[i].idx); n2++; break; }
              }
            });
            if (n2) { try { saveState(); } catch (e) {} }
            return n2;
          }

          function auditFloors() {
            const s = ensureSyncState();
            const all = chatSegments();
            const now = {};
            all.forEach(function (m) { now[Number(m.idx)] = textSig(m.text); });
            const prev = (s.floorSig && typeof s.floorSig === 'object') ? s.floorSig : null;
            if (!prev || !Object.keys(prev).length) {
              s.floorSig = now;
              s._histGone = false;
              return { dirty: [], fresh: true };
            }
            const prevKeys = Object.keys(prev).map(Number).filter(function (x) { return !isNaN(x); });
            const dirty = [];
            prevKeys.forEach(function (n) {
              if (now[n] === undefined || now[n] !== prev[n]) dirty.push(n);
            });
            dirty.sort(function (x, y) { return x - y; });
            // 摘要插件收走旧楼、或者存档整体错位：对不上的是大半本历史，不是玩家删的那一楼。
            // 这种情况只重建基准，绝不回退，也不按楼层撤人。
            const gone = dirty.length > prevKeys.length * 0.5 ||
              (dirty.length > 2 && prevKeys.length && dirty[0] === Math.min.apply(null, prevKeys));
            s.floorSig = now;
            s._histGone = !!gone;
            return { dirty: gone ? [] : dirty, fresh: false };
          }

          // 由指纹定下来的「这一楼没了」去撤人：谁是在这些楼层里登场的，谁就跟着走。
          // 不搜名字——名字在别处被提到，不等于这个人还在。
          function dropPeopleByFloors(dirty) {
            if (!dirty || !dirty.length) return [];
            const p = appState.player;
            if (!Array.isArray(p.npcList) || !p.npcList.length) return [];
            const set = {};
            dirty.forEach(function (n) { set[n] = 1; });
            const gone = [];
            p.npcList = p.npcList.filter(function (n) {
              const at = Number(n && n.sinceIdx);
              if (!isNaN(at) && set[at]) { gone.push(String(n.name || '')); return false; }
              return true;
            });
            if (gone.length) {
              gone.forEach(function (nm) {
                try { if (appState.affinityShown) delete appState.affinityShown[nm]; } catch (e) {}
                try { if (appState.affinityPaid) delete appState.affinityPaid[nm]; } catch (e) {}
              });
              saveState();
            }
            return gone;
          }

          // 这一档面板一次都没同步过：游标是初始值，没有楼层指纹，没有已读记录。
          // 这种档里任何"比对楼层""按正文核名"的动作都没有比对对象，
          // 硬跑只会拿别的档留下的东西去撤，撤完还弹一句玩家看不懂的话。
          function isUntouchedScope() {
            const s = ensureSyncState();
            if (Number(s.lastIdx) >= 0) return false;
            if (s.floorSig && typeof s.floorSig === 'object' && Object.keys(s.floorSig).length) return false;
            if (Array.isArray(s.seen) && s.seen.length) return false;
            return true;
          }

          // ============================================================
          // 面板状态 ⇄ 正文楼层的对账（整包重写）
          // ------------------------------------------------------------
          // 旧实现有三处致命依赖，任何一处失效都会让「删了的剧情退不掉」：
          //   ① 用 ctx.chat 的数组下标当楼层号 —— 扩展跑在 iframe 里时 ctx.chat 常常是空快照；
          //   ② 用「前缀哈希链」判断哪一楼被删 —— 删中间一楼会让后面所有楼的哈希全断，
          //      于是它一次把后面十几楼的状态全丢掉；
          //   ③ 判断「历史被摘要收走」的阈值写错，玩家删掉开头几楼就会被当成「整本历史被压缩」，
          //      直接放弃回滚。
          // 现在只依赖一件事：那一段正文的**内容指纹**还在不在。
          // 内容还在，状态就是有效的；内容没了（删楼、重 roll），就退到最近一份还在的状态。
          // ============================================================
          function reconcileToFloors(all) {
            const s = ensureSyncState();
            const res = { moved: false, floor: -1, orphan: false, deleted: false, same: false };
            const box = s.floorSnap;
            if (!box || typeof box !== 'object') { res.orphan = !!s._snapSig; return res; }
            const present = {};
            (all || []).forEach(function (m) {
              const sg = textSig(cleanSegText(m.text));
              if (sg) present[sg] = m.idx;
            });
            const keys = Object.keys(box).map(Number).filter(function (n) { return !isNaN(n); })
              .sort(function (a, b) { return b - a; });
            let hit = null, hitSig = '';
            for (let i = 0; i < keys.length; i++) {
              let o = null;
              try { o = JSON.parse(box[String(keys[i])] || 'null'); } catch (e) { o = null; }
              if (!o || !o.p) continue;
              const sg = String(o.sig || '');
              if (!sg) continue;
              if (present[sg] !== undefined) { hit = o; hitSig = sg; res.floor = present[sg]; break; }
              res.deleted = true;   // 这一份状态锚定的那段正文已经不在了
            }
            if (!hit) { res.orphan = true; return res; }
            if (hitSig === String(s._snapSig || '')) { res.same = true; return res; }
            const p = appState.player;
            try {
              Object.keys(p).forEach(function (k) { delete p[k]; });
              Object.assign(p, JSON.parse(JSON.stringify(hit.p)));
            } catch (e) { return res; }
            appState.affinityPaid = hit.paid || {};
            appState.affinityShown = hit.shown || {};
            appState.loreAt = hit.loreAt || appState.loreAt || {};
            appState.cleared = Array.isArray(hit.cleared) ? hit.cleared : [];
            appState.choices = Array.isArray(hit.choices) ? hit.choices : [];
            // 论坛不跟着楼层回滚：删楼是为了退回剧情，不是为了让刚刷出来的帖子消失。
            // zone 要跟着回滚：删掉的如果正是「进副本」那几楼，这个决定本身就不存在了，
            // 判定必须和数据一起退回主世界，不然会变成「数据是主世界的、判定挂在副本」。
            // 例外：玩家刚点了「进副本/回主世界」还没生成新一轮（holdState），以他点的为准。
            if (hit.zone && typeof hit.zone === 'object' && !appState.zoneHold) {
              const _wasInst = zoneMode() === 'inst';
              try {
                appState.zone = JSON.parse(JSON.stringify(hit.zone));
                ensureZone();
                if (_wasInst && zoneMode() === 'home') {
                  appState.activeWorld = '';
                  try { syncLoreInjection(); } catch (e) {}
                }
              } catch (e) {}
            }
            s._snapSig = hitSig;
            s.lastIdx = res.floor;
            res.moved = true;
            try { ensureZone(); } catch (e) {}
            try { selfHealInstanceFlag(); } catch (e) {}
            saveState();
            return res;
          }

          // ============================================================
          // 命令即事实：玩家自己在输入框里敲了 [进入新副本]/[结算脱离副本]，
          // 那就是他的决定，跟点按钮等价。这里只认这两条命令原文，不做任何推断。
          // （以前不走按钮就没法进副本，面板一直认为他在主世界。）
          // ============================================================
          function applyZoneCommandsFromChat() {
            try {
              const z = ensureZone();
              const rows = [];
              const ctx = getSTContext();
              if (ctx && Array.isArray(ctx.chat) && ctx.chat.length) {
                ctx.chat.forEach(function (m, i) {
                  if (!m || !m.is_user) return;
                  const t = String(m.mes || '');
                  if (t.indexOf('[进入新副本]') < 0 && t.indexOf('[结算脱离副本]') < 0) return;
                  rows.push({ i: i, t: t });
                });
              }
              if (!rows.length) {
                let k = -1;
                hostDoc.querySelectorAll('#chat .mes').forEach(function (node) {
                  k += 1;
                  const isUser = node.getAttribute('is_user') === 'true' ||
                    (node.querySelector('.mes_block') && node.querySelector('.mes_block').classList.contains('user'));
                  if (!isUser) return;
                  const txt = (node.querySelector('.mes_text') || node).textContent || '';
                  if (txt.indexOf('[进入新副本]') < 0 && txt.indexOf('[结算脱离副本]') < 0) return;
                  rows.push({ i: k, t: String(txt) });
                });
              }
              rows.sort(function (a, b) { return a.i - b.i; });
              let changed = false;
              rows.forEach(function (r) {
                if (r.i <= Number(z.cmdAt === undefined ? -1 : z.cmdAt)) return;
                if (r.t.indexOf('[结算脱离副本]') >= 0) {
                  if (zoneMode() === 'inst') { leaveDungeon({ settle: true, silent: true }); changed = true; }
                  z.cmdAt = r.i;
                  return;
                }
                // 兼容两种写法：新版把名字写在 [世界] 的值里，旧命令里有 [副本名] 就优先认它
                const mn = r.t.match(/\[副本名\]\s*[:：]\s*([^\n]+)/);
                const m = mn || r.t.match(/\[世界\]\s*[:：]\s*([^\n]+)/);
                const nm = m ? String(m[1]).trim().slice(0, 40) : '';
                if (!nm) return;
                z.cmdAt = r.i;
                if (zoneMode() === 'inst' && zoneWorld() === nm) return;   // 按钮已经先办过了
                enterDungeon(nm, { silent: true });
                changed = true;
              });
              if (changed) { try { saveState(); } catch (e) {} }
              return changed;
            } catch (e) { return false; }
          }

          function collectNewSegments() {
            const s = ensureSyncState();
            const all = chatSegments();
            const _cntNow = all.length;
            let pruned = false;
            let restored = false;
            let orphan = false;
            if (!isUntouchedScope()) {
              try {
                const rr = reconcileToFloors(all);
                if (rr.moved) { pruned = true; restored = true; }
                if (rr.deleted) pruned = true;
                if (rr.orphan) orphan = true;
                s.orphan = !!orphan;
              } catch (e) { console.warn('[万界快穿面板] 楼层对账失败', e); }
              // 撤人不再靠「名字在正文里搜不到」：正文里叫他三皇子、册子上写萧珩，这一搜就误撤。
              // 删掉的那几楼如果只有他登场，回滚本身就会把整份状态（包括他）一起退掉，
              // 这比按名字猜准得多。这里只补一次登场楼层的锚点，供体检显示用。
              try { migrateSinceIdx(); } catch (e) {}
            }
            if (typeof s.lastCount === 'number' && _cntNow < s.lastCount) pruned = true;
            s.lastCount = _cntNow;
            // 游标不许停在有效范围外：删了最后一楼，游标要跟着退回来
            const _lastId = all.length ? all[all.length - 1].idx : -1;
            if (_lastId >= 0 && Number(s.lastIdx) > _lastId) {
              s.lastIdx = _lastId;
              saveState();
            }
            if (restored) {
              try { renderAllViews(); } catch (e) {}
              try { showToast('已按当前正文回退到第 ' + s.lastIdx + ' 楼的面板状态'); } catch (e) {}
            }
            // 反向的坑：游标是 -1 但指纹库已经有东西，说明状态被重置过。
            // 这时候拿 -1 去比楼层会把全部前情重抽一遍，直接按指纹库的进度夹到末尾
            if (all.length && s.lastIdx < 0 && s.seen.length) {
              s.lastIdx = _lastId;
              saveState();
            }
            const segs = [];
            all.forEach(function (m) {
              const clean = cleanSegText(m.text);
              if (!clean) return;
              const sig = textSig(clean);
              const byIdx = m.idx > s.lastIdx;
              const bySig = s.seen.indexOf(sig) < 0;
              if (!byIdx && !bySig) return;
              segs.push({ idx: m.idx, text: clean, sig: sig });
            });
            // 一次最多送 8 层：多了就丢最早的，但丢了几层要记在 _dropped 里，
            // 由体检和日志如实报出去，不许一声不吭地少读。
            const CAP = 8;
            let dropped = 0;
            let outSegs = segs;
            if (segs.length > CAP) {
              dropped = segs.length - CAP;
              outSegs = segs.slice(-CAP);
            }
            chatSegments._seenAll = all.length;
            return { segs: outSegs, lastAll: _lastId, dropped: dropped, visible: all.length, pruned: pruned, restored: restored, orphan: orphan };
          }

          function syncWarnSet(state, text) {
            const box = hostDoc.getElementById('st-wh-sync-warn');
            const txt = hostDoc.getElementById('st-wh-sync-warn-txt');
            if (!box) return;
            if (state === 'hide') { box.style.display = 'none'; return; }
            box.style.display = 'flex';
            box.className = 'st-wh-pending' + (state === 'bad' ? ' st-wh-sync-bad' : '');
            if (txt) txt.textContent = text || '';
          }

          function updateSyncWarn() {
            const s = ensureSyncState();
            if (s.busy) { syncWarnSet('busy', '⏳ 正在同步面板…'); return; }
            let _cfg = null;
            try { _cfg = getActiveApi(); } catch (e) {}
            if (!_cfg || !_cfg.base || !_cfg.key || !_cfg.model) {
              syncWarnSet('bad', '⚠ 还没配副 API，面板不会自动更新 · 点这里去「设置」填一套');
              return;
            }
            if (Number(s.fails) > 0) {
              const from = Number(s.failFrom) >= 0 ? (Number(s.failFrom) + 1) + ' 楼' : '上次';
              syncWarnSet('bad', '⚠ ' + from + '起同步失败（连续 ' + s.fails + ' 次），面板停在旧数据 · 点这里重试');
              return;
            }
            syncWarnSet('hide');
          }

          // 抽取器手里只有正文，它不可能凭空知道「这个世界本来就该有哪些人」。
          // 原世界的底子全在角色卡里（人设、场景、开场白），这里读出来当素材喂给它。
          function getCharCardBrief() {
            const cut = function (s, n) { return String(s || '').replace(/\r/g, '').trim().slice(0, n); };
            let card = null;
            try {
              const ctx = getSTContext();
              if (ctx) {
                const arr = ctx.characters;
                if (Array.isArray(arr) && arr.length) {
                  let ch = null;
                  const id = Number(ctx.characterId);
                  if (!isNaN(id) && arr[id]) ch = arr[id];
                  if (!ch && ctx.name2) ch = arr.filter(function (x) { return x && x.name === ctx.name2; })[0] || null;
                  if (!ch && arr.length === 1) ch = arr[0];
                  if (ch) card = ch;
                }
              }
            } catch (e) {}
            // 原生上下文读不到时，试酒馆助手（不同版本方法名不一样，能中一个就行）
            if (!card) {
              try {
                const th = hostWin.TavernHelper || window.TavernHelper;
                if (th && typeof th.getCharData === 'function') card = th.getCharData();
              } catch (e) {}
              try {
                if (!card) {
                  const th = hostWin.TavernHelper || window.TavernHelper;
                  if (th && typeof th.getCharacter === 'function') card = th.getCharacter();
                }
              } catch (e) {}
            }
            if (!card || typeof card !== 'object') return '';
            const nm = cut(card.name, 40);
            const desc = cut(card.description, 5000);
            const pers = cut(card.personality, 1200);
            const scen = cut(card.scenario, 2000);
            const first = cut(card.first_mes || card.firstMessage, 800);
            if (!desc && !pers && !scen && !first) return '';
            let out = '\n\n【角色卡原设定（作者写的，不是正文，世界与重要人物的底子在这里）】';
            if (nm) out += '\n角色：' + nm;
            if (desc) out += '\n人设：' + desc;
            if (pers) out += '\n性格：' + pers;
            if (scen) out += '\n场景：' + scen;
            if (first) out += '\n开场：' + first;
            return out;
          }

          function autoSync(opts) {
            opts = opts || {};
            // 后台跑的时候面板可能没打开过；先确认 appState 属于当前这条聊天
            try { refreshScopeIfNeeded(); } catch (e) {}
            const s = ensureSyncState();
            if (s.busy) {
              // 上一次请求卡住（手机断网、接口挂起、页面切走）会把 busy 永远钉在 true，
              // 之后每一轮都在这里静默跳过，看上去就是「面板再也不更新」。
              const held = Date.now() - Number(s.busyAt || 0);
              if (held > 120000) {
                s.busy = false;
                s.busyAt = 0;
                pushSyncLog({ read: 0, took: 0, res: '上一次请求卡住 ' + Math.round(held / 1000) + 's，已强制解锁' });
                try { setSyncBusy(false); } catch (e) {}
              } else {
                // 正常情况下跳过也要留痕，不然玩家只会看到「点了没反应」
                const _lg = Array.isArray(s.log) ? s.log : [];
                const _l0 = _lg[_lg.length - 1];
                if (!_l0 || !_l0.busy || Date.now() - Number(_l0.at || 0) > 60000) {
                  pushSyncLog({ read: 0, took: 0, busy: true, res: '上一次还在跑，本轮跳过' });
                }
                return Promise.resolve(false);
              }
            }
            // 重读模式：这几段以前已经计过分、动过账，这一次只校准面板文字，不许再算一遍钱和进度
            let _replayMode = false;
            const cfg = getActiveApi();
            // _mockReply 只给自动化测试用：直接喂一份「抽取器回复」，其余流程一步不少地真跑。
            if (opts._mockReply === undefined && (!cfg || !cfg.base || !cfg.key || !cfg.model)) return Promise.resolve(false);

            // 先看这一档里有没有玩家自己敲的进入/结算命令，再读楼层——判定先于抽取。
            try { applyZoneCommandsFromChat(); } catch (e) {}
            const got = collectNewSegments();
            // 每次同步留一行记录：读了几楼、从哪个通道读的、退到第几楼。
            // 出问题时玩家把这几行发过来就够了，不用描述半天。
            try {
              const _s0 = ensureSyncState();
              if (!Array.isArray(_s0.log)) _s0.log = [];
              _s0.log.push({
                at: new Date().toISOString().slice(11, 19),
                segs: (got.segs || []).length,
                floors: (got.segs || []).map(function (x) { return x.idx; }).join(','),
                visible: got.visible, src: (function () { try { return chatSegments._src; } catch (e) { return '?'; } })(),
                rollback: !!got.restored, orphan: !!got.orphan, zone: zoneMode() + (zoneWorld() ? ('·' + zoneWorld()) : '')
              });
              if (_s0.log.length > 8) _s0.log = _s0.log.slice(-8);
            } catch (e) {}
            let segs = got.segs;
            if (!segs.length) {
              // 手动点同步却卡在末尾：不是没东西可抽，是游标已经顶到最后一条了。
              // 这种情况退回去重读最近几段，用新素材把面板重新校准一遍，别让玩家点了没反应。
              if (opts.manual || opts.force) {
                const all = chatSegments();
                const back = Math.max(1, Math.min(Number(opts.force) || 3, all.length));
                const tail = all.slice(all.length - back).map(function (m) {
                  const clean = String(m.text)
                    .replace(/<wh_panel>[\s\S]*?<\/wh_panel>/gi, '')
                    .replace(/\[WH_PANEL\][\s\S]*?\[\/WH_PANEL\]/gi, '')
                    .replace(/^[ \t]*CHOICE[ \t]*[|｜].*$/gim, '')
                    .trim();
                  return { idx: m.idx, text: clean };
                }).filter(function (m) { return m.text; });
                if (!tail.length) {
                  showToast('这条聊天里还没读到正文，先聊一句再点我');
                  return Promise.resolve(false);
                }
                segs = tail;
                _replayMode = true;
                showToast('已是最新，改为重读最近 ' + tail.length + ' 段重新校准');
              } else {
                return Promise.resolve(false);
              }
            }
            // 一次最多 8 段；超出的留到下一轮（取最早的 8 段，游标只推到本批末尾，绝不跳过）
            if (segs.length > 8) segs = segs.slice(0, 8);

            const p = appState.player;
            // 发请求这一刻的档位：回包时如果人已经切到别的聊天，这份数据一个字都不许写
            const scopeAtStart = String(appState._scope || '');
            // 请求发出这一刻的本地快照：回包时用来判断玩家有没有在等待期间买了东西
            const snap = {
              coins: String(p.coins),
              bag: JSON.stringify(p.bag || []),
              sale: JSON.stringify(p.sale || [])
            };
            // 抽这一批之前的整份存档。重 roll 同一楼时靠它把这一楼的结果擦干净重来，
            // 不然两个版本的人会同时挂在册子上，玩家还没决定留哪个就先被记了两份。
            let _playerBefore = '';
            try {
              // 存档里必须连同 appState 上那几本账一起存：只存 player 的话，重 roll 退回去之后，
// 好感付账表、世界概述分档、通关册、选项都停在新版本上，人回来了账却没回来。
              _playerBefore = JSON.stringify({
                p: p,
                paid: appState.affinityPaid || {},
                shown: appState.affinityShown || {},
                loreAt: appState.loreAt || {},
                cleared: appState.cleared || [],
                choices: appState.choices || []
              });
            } catch (e) {}
            // 抽之前先把过期的货撤掉：喂给模型的货架快照是干净的，它才知道空了几格、该不该补
            try { if (purgeExpiredSale(p)) saveState(); } catch (e) {}
            const last = JSON.stringify({
              status: p.status, world: p.world, mode: p.mode, relation: p.relation,
              scene: p.scene, npcs: p.npcs, userMask: p.userMask, charMask: p.charMask,
              mainQuestTitle: isPlaceholder(p.mainQuestTitle) ? '' : p.mainQuestTitle, mainQuestProgress: p.mainQuestProgress,
              mainQuestDesc: isPlaceholder(p.mainQuestDesc) ? '' : p.mainQuestDesc, subs: p.subs, sale: p.sale, bag: p.bag,
              hp: p.hp, sp: p.sp, cond: p.cond, date: p.date,
              desire: isPlaceholder(p.desire) ? '' : p.desire,
              lore: p.lore, npcList: p.npcList
            });

            // 只留结尾会把开头的世界观、卷名、场景交代切掉，抽取器就永远建不起世界概述。
            // 头尾各留一段，中间省略，两头的信息都不丢。
            // 不偷偷裁：默认整段全给，重要的话往往就落在被截掉的那一段里。
            // 只有真的超出预算才压缩，而且压了哪、丢了多少，都写在正文里，让模型和人都看得见。
            const PER_SEG_LIMIT = 6000;
            const TOTAL_LIMIT = 18000;
            const packSeg = function (t, limit) {
              const str = String(t || '');
              if (str.length <= limit) return str;
              const headLen = Math.floor(limit * 0.45);
              const tailLen = Math.max(200, limit - headLen - 26);
              const head = str.slice(0, headLen);
              const tail = str.slice(-tailLen);
              const lost = str.length - head.length - tail.length;
              return head + '\n…（此处省略 ' + lost + ' 字）…\n' + tail;
            };
            let _rawTotal = 0;
            segs.forEach(function (x) { _rawTotal += String(x.text || '').length; });
            let _perLimit = PER_SEG_LIMIT;
            if (_rawTotal > TOTAL_LIMIT) {
              // 段数一多就平均分，别让最长的一段把预算吃光
              _perLimit = Math.max(1200, Math.floor((TOTAL_LIMIT - segs.length * 24) / Math.max(1, segs.length)));
            }
            const body = segs.map(function (x, i) {
              return '【第' + (i + 1) + '段】\n' + packSeg(x.text, _perLimit);
            }).join('\n\n');

            // 日期本地先抓一遍：模型经常把它当卷标题不敢用，等它回包这条就永远是「未记录」。
            // 抓到了直接写，抓不到才交给模型。
            try {
              let _dh = '';
              segs.forEach(function (x) { const d = grabDate(x.text); if (d) _dh = d; });
              // 只扫新段是不够的：日期通常只在卷首那一楼写一次，后面几十楼都不再重复，
              // 于是每轮都抓不到、首页永远「未记录」。新段没有就回扫最近 20 段，取最靠后的一次。
              if (!_dh) {
                try {
                  const _hist = chatSegments();
                  if (_hist && _hist.length) {
                    _hist.forEach(function (x) { const d = grabDate(x.text); if (d) _dh = d; });
                  }
                } catch (e) {}
              }
              if (_dh && _dh !== String(p.date || '')) {
                p.date = _dh;
                const _w = worldStamp(_dh);
                if (_w) appState._worldNow = _w;
                try { saveState(); } catch (e) {}
              }
            } catch (e) {}

            const sys = '你是快穿语C面板的数据抽取器。根据新增正文，更新面板状态。只输出一个 JSON 对象，不要解释，不要代码块。' +
              '正文里没提到的字段一律沿用上一次的值，不许自己补、不许清空；支线的 due 必须原样照抄上一次的数据，除非正文明确写了新期限。' +
              'deltas 是本轮气运回收进度的逐段增减：正好 ' + segs.length + ' 个整数，与新增正文的段数一一对应，每段只能是 -3 到 3，多数情况是 1，没有变化写 0。不要给总分，不要合并成一段。' +
              'choices 是此刻玩家真正能做的 2~3 件事，动作不超过 12 字、动宾结构，方向不超过 16 字、是钩子不是解释；凑不出就少给，别写「继续观察」「随机应变」这类空话。' +
              'lore 是副本的底子：开场那轮写出来，之后没变就原样照抄，一个字都别改。' +
              'userMask / charMask 只填姓名，不填身份；userMaskTitle / charMaskTitle 填身份，必须是从正文或角色卡里读到的、跨场景都成立的东西（家世、职业、位置），当场的座位与场合角色（宾客、主客、座上宾、同行者）不算身份。正文没写就留空，一个字都不许编。' +
              'npcList 只写在场或有变化的人，最多 8 个，没提到的人不要删、不要补。' +
              'npcList 里只填正文能支撑的东西：plan 是他眼下要去做的事，secret 是正文里露出苗头、还没被挑破的事；推不出来就留空，不许编幕后真相。' +
              'coinDelta 只写这几段正文里明确发生的收支（买东西、领报酬），不许拿余额反推、没写就填 0。' +
              'cleared 只在副本正式结算时填，其余时候给空数组。结构：' + PANEL_JSON_SCHEMA;

            let sysFull = sys +
              // 抽取器只负责「这一楼发生了什么」，不负责「我在哪个副本」。副本名是玩家定死的，
              // 它爱写什么都改不了；这样它把「东宫」写成世界名也不会再触发整份清场。
              'world 填这一楼正文里人待着的地点（「东宫书房」「城西码头」这种），不是副本题名；拿不准就留空。' +
              'lore.world 写这个世界是什么地方、什么时代、什么规矩；lore.fault 写它正在出什么毛病；lore.end 写如果没人管会烂成什么样。' +
              '世界全貌按角色卡原设定写，正文没交代的部分以角色卡为准，两边都没有就留空，不许编。' +
              'lore.zones 是这个世界的场域清单，开场那轮给 6~8 个短名（书房、庭院、商会、码头、城外这种），之后没变就原样照抄。' +
              'npcList 只收三种人，多一个都不收：伪主角、原主角、{{char}}。' +
              'met 是「见过没有」：正文里露了面的写 1；开场那轮把这个世界里本来就有分量、这一局会反复出场的人一并列上，' +
              '正文还没让他出场的写 0，身份按原作设定填好，等他出场再把 met 改成 1。' +
              'met=0 的人不写动向、不写秘密、不写此刻在哪，只填名字、定位和身份。' +
              '角色卡里写明的这些人在这一段里露过面就必须收进来，正文只提了一句也不许漏。' +
              '其他人一律不收——管家、父辈、上司、搭档、只露一面的过场人物，哪怕戏份不少也不收。不要为了凑数往里塞人。' +
              'tag 只有三个值：伪主角（气运之子，主线压的就是他）、原主角（原男主原女主）、{{char}}（跟随穿越的那位）。' +
              '分不清是哪一个就留空，留空这个人就不会进册子。宁可漏，不许硬塞一个最近似的。' +
              '如果这一轮刚进副本，册子上的人只有名字和脾性，身份、场域、所在地一律按新世界重写，不许沿用主世界的公司、职务、城市：那些东西在这个世界不存在。' +
              '人和地方都必须长在当下这一轮所在的世界里：role、location、zone 只能来自这个世界的设定与 lore.zones，别处世界的地名、住处、机构、头衔一个字都不许搬进来，名字像也不行。' +
              'location 拿不准就照 lore.zones 里最近的那个写，还拿不准就留空；留空比编一个别处的地名强。' +
              'affinity 是好感 0~100，只有伪主角不给，其余人都要给。第一次照面最多给到 10；涨一分都要有正文里指得出来的具体举动，没实质进展就原样照抄上一次，绝不许因为聊了几句、给个好脸就跳到 50 以上。' +
              'zone 填他此刻所在的场域，必须从 lore.zones 里挑一个，挑不到就按最接近的填。' +
              'sys.sysLine 是 001 看到这一轮最想吐槽的一句话，30 字内，可以阴阳、可以刻薄，不许是夸奖，不许解释剧情，凑不出就留空。' +
              'sale 是「皮埃尔跨界杂货铺」的限时货：这里只卖眼下这个世界里真能拿出来卖的东西，现代都市别卖修真的药丸，修真界也别出现手机和外卖。' +
              '每次推送看这一轮的处境自己编一两件：可以正好解玩家眼下的急，也可以纯粹没用但好玩（好听到不像话的一小段琴音、没什么用但很好吃的东西、漂亮得没道理的小玩意儿）。' +
              '必须是具体物件配具体效果，名字八个字以内、效果一句话，不许出「系统福利」「万能礼包」「神秘大礼」这种空壳。' +
              '用处大的卖得贵（1000 以上），寻常小物 100~300，不好归类的 400~900。' +
              'expire 一律写成「剩余 N 天」，N 只取 1、3、5、7 之一；短期的东西也可以写「剩余 24 小时」。' +
              '货架上还挂着同样的东西就别重复上；没有合适的就不上，给空数组，别为了凑数硬编。' +
              getCharCardBrief();

            const user = '【上一次面板数据】' + last + '\n\n【新增正文，共 ' + segs.length + ' 段】\n' + body +
              '\n\n请输出更新后的 JSON。';

            s.busy = true;
            s.busyAt = Date.now();
            try { setSyncBusy(true); } catch (e) {}
            updateSyncWarn();
            if (opts.manual) showToast('🔄 正在同步面板…');

            const _call = (opts._mockReply !== undefined)
              ? Promise.resolve(JSON.stringify(opts._mockReply))
              : callSecondaryAPI([
                { role: 'system', content: sysFull },
                { role: 'user', content: user }
              ], 4000);
            return _call.then(function (text) {
              const _raw = String(text || '');
              if (!_raw.trim()) throw new Error('EMPTY 返回为空');
              const obj = extractJson(_raw);
              if (!obj) {
                // 剥完思维链还是空的，说明模型只说了心里话没给 JSON，这一类要单独叫出来
                const _after = stripThink(_raw).trim();
                if (!_after) throw new Error('NOTJSON 只剩思维链，没有 JSON：' + _raw.replace(/\s+/g, ' ').slice(0, 60));
                throw new Error('NOTJSON 不是 JSON：' + _raw.replace(/\s+/g, ' ').slice(0, 60));
              }
              // 等待期间切了聊天：这份回包属于上一个档，直接丢掉，连游标都不动
              if (scopeAtStart !== String(chatScope() || '')) {
                console.warn('[万界快穿面板] 回包时聊天已切换（' + scopeAtStart + ' → ' + chatScope() + '），本次结果已丢弃');
                return false;
              }
              applySyncResult(obj, segs, snap, { noDelta: _replayMode });
              appState.holdState = false;
              appState.zoneHold = false;
              s.lastIdx = segs[segs.length - 1].idx;
              // 副本里第一楼正文落地了：把「进副本」这个决定钉在这一楼。
              // 这一楼以后被删掉，就等于进副本这段剧情没发生过，面板要跟着退回主世界。
              try {
                const _z = ensureZone();
                if (_z.mode === 'inst' && Number(_z.since) < 0 && segs.length) {
                  _z.since = Number(segs[0].idx);
                  _z.enterAt = -1;
                  _z.sinceVer = 2;
                  saveState();
                }
              } catch (e) {}
              // 这一楼结束时的状态留一份，锚点用「这段正文的指纹」。
              // 删掉这一楼，指纹在正文里就找不到了，面板自动退到上一份还在的。
              try { saveFloorSnap(s.lastIdx, String((segs[segs.length - 1] || {}).sig || '')); } catch (e) {}
              if (_playerBefore) {
                try {
                  const bm = s.beforeSnap && typeof s.beforeSnap === 'object' ? s.beforeSnap : (s.beforeSnap = {});
                  bm[String(s.lastIdx)] = _playerBefore;
                  // 只留最近三批，再往前的楼玩家不会回滚了
                  const ks = Object.keys(bm);
                  if (ks.length > 3) ks.slice(0, ks.length - 3).forEach(function (k) { delete bm[k]; });
                } catch (e) {}
              }
              // 把这一版算完的样子存一份：滑回同一版时直接取上次的结果，不重抽，省一次副 API，
              // 也不会因为重新抽一次而给出跟第一次不一样的账。
              try {
                const _lastSeg = segs[segs.length - 1] || {};
                const _vkey = String(_lastSeg.idx) + '|' + textSig(segs.map(function (x) { return x.text; }).join('\n'));
                const vc = (s.verCache && typeof s.verCache === 'object') ? s.verCache : (s.verCache = {});
                vc[_vkey] = {
                  p: JSON.stringify(appState.player),
                  paid: JSON.stringify(appState.affinityPaid || {}),
                  shown: JSON.stringify(appState.affinityShown || {}),
                  loreAt: JSON.stringify(appState.loreAt || {}),
                  cleared: JSON.stringify(appState.cleared || []),
                  choices: JSON.stringify(appState.choices || [])
                };
                s.verOrder = Array.isArray(s.verOrder) ? s.verOrder : [];
                s.verOrder.push(_vkey);
                while (s.verOrder.length > 10) delete vc[s.verOrder.shift()];
              } catch (e) {}
              segs.forEach(function (x) { markSeenSig(x.sig || textSig(x.text)); });
              pushSyncLog({ read: (got && got.segs ? got.segs.length : segs.length), took: segs.length, head: String((segs[0] && segs[0].text) || '').replace(/\s+/g, ' ').slice(0, 36), res: _replayMode ? '重读校准成功' : '成功' });
              s.fails = 0;
              s.failFrom = -1;
              s.lastOkAt = Date.now();
              // 同步成功说明 AI 已经写过新正文、后台事实被读过了：清掉注入，免得下一轮重演
              try {
                if (appState.pending && appState.pending.length) { appState.pending = []; uninjectPendingPrompt(); }
              } catch (e) {}
              saveState();
              renderAllViews();
              if (opts.manual) showToast('✨ 面板已同步');
              return true;
            }).catch(function (err) {
              const _ce = classifySyncError(err);
              s.lastErr = { code: _ce.code, label: _ce.label, hint: _ce.hint, at: Date.now() };
              pushSyncLog({ read: (got && got.segs ? got.segs.length : segs.length), took: segs.length, head: String((segs[0] && segs[0].text) || '').replace(/\s+/g, ' ').slice(0, 36), res: _ce.label + '（' + _ce.code + '）' });
              s.fails = Number(s.fails || 0) + 1;
              if (Number(s.failFrom) < 0) s.failFrom = segs[0].idx;
              saveState();
              console.warn('[快穿面板] 副 API 同步失败（数据保留，下一轮补）', err);
              if (opts.manual) {
                showToast('⚠️ ' + _ce.label + '：' + _ce.hint + '（数据保留，下一轮自动补）');
              }
              return false;
            }).then(function (ok) {
              s.busy = false;
              s.busyAt = 0;
              try { setSyncBusy(false); } catch (e) {}
              updateSyncWarn();
              return ok;
            }, function (err) {
              // 前面任何一步炸了也要把锁放掉，否则这个档从此再也不抽
              s.busy = false;
              s.busyAt = 0;
              try { setSyncBusy(false); } catch (e) {}
              updateSyncWarn();
              throw err;
            });
          }

          // 占位值 = 「还没抽到」。它只能用于显示层兜底，绝不能存下来再当数据喂回给模型：
          // 模型读到「执念：未明」会照抄「未明」，读到「主线：暂无主线」会照抄「暂无主线」，
          // 一旦存进档案就等于把这个字段判了死刑。
          function isPlaceholder(v) {
            const s = String(v === undefined || v === null ? '' : v).trim();
            if (!s) return true;
            return /^(未明|未记录|未建立|未填写|暂无|暂无主线|未知|不详|无|没有|空|待定|null|undefined|nan|-|—|--|\?|？)$/.test(s);
          }

          // 本轮抽到的「纯剧情字段」。必须在 clearInstanceData 之后调用。
          // 当前正文最后一楼是第几楼。判定"发生在哪一楼"要报得出来，玩家才信这个结论不是随口给的。
          function lastFloorIdx() {
            try {
              const all = chatSegments();
              return all.length ? Number(all[all.length - 1].idx) : -1;
            } catch (e) { return -1; }
          }

          function applyStoryFields(p, o) {
            ['scene', 'npcs', 'userMask', 'charMask', 'userMaskTitle', 'charMaskTitle', 'mainQuestDesc']
              .forEach(function (k) {
                if (o[k] === undefined || o[k] === null) return;
                if (isPinned(k)) return;          // 玩家手改过、还锁着，就不许盖
                const v = String(o[k]).trim();
                if (v) p[k] = v.slice(0, 120);
              });
            // 马甲里混进来的场合身份在这里剥掉（「邵荆门（宾客）」→「邵荆门」）
            p.userMask = cleanMask(p.userMask) || p.userMask;
            p.charMask = cleanMask(p.charMask) || p.charMask;
            // 这一世的姓名是开局定死的：模型换个叫法、换个身份名，不许它覆盖。
            // 只允许在空着的时候补上——「定好了又跳走」正是名字每轮不一样的原因。
            if (p._idLocked) {
              const _lm = appState._lockedMask || (appState._lockedMask = {});
              const _k = String(p._lastWorld || p.world || '');
              const _hit = _lm[_k];
              if (_hit) {
                if (_hit.me) { p.userMask = _hit.me; if (_hit.meTitle) p.userMaskTitle = _hit.meTitle; }
                if (_hit.ta) { p.charMask = _hit.ta; if (_hit.taTitle) p.charMaskTitle = _hit.taTitle; }
              } else if (p.userMask) {
                _lm[_k] = { me: p.userMask, meTitle: p.userMaskTitle || '', ta: p.charMask || '', taTitle: p.charMaskTitle || '' };
              }
            }
            // 时间单独判：模型经常把「卷2」、场景名、「未记录」当成日期塞进来，
            // 一旦写进去，本地明明抓到了真日期也会被这三个字盖掉，首页就永远显示未记录。
            // 只认长得像时间的串，其余一律不采信（保留上一次/本地抓到的值）。
            if (o.date !== undefined && o.date !== null && !isPinned('date')) {
              const _cd = String(o.date).trim();
              if (_cd && looksLikeDate(_cd)) {
                p.date = _cd.slice(0, 40);
                const _w = worldStamp(p.date);
                if (_w) appState._worldNow = _w;   // 世界时间往前走，限时货的倒计时才跟着走
              }
            }
            // 主线标题：一个副本只有一个，首次写下就锁住，之后不许被重抽改名
            if (o.mainQuestTitle !== undefined && o.mainQuestTitle !== null && !isPinned('mainQuestTitle')) {
              const _t = String(o.mainQuestTitle).trim();
              if (!isPlaceholder(_t) && isPlaceholder(p.mainQuestTitle)) p.mainQuestTitle = _t.slice(0, 30);
            }
            // 执念：一个副本只有一句，首次抽到就冻住。世界书写明「执念不得改写」，
            // 所以它不跟着每轮重抽走 —— 每轮重抽只会越抽越散，最后连原句都留不下。
            if (o.desire !== undefined && o.desire !== null && !isPinned('desire')) {
              const _d = String(o.desire).trim();
              if (!isPlaceholder(_d) && isPlaceholder(p.desire)) p.desire = _d.slice(0, 150);
            }

            // 执念进度：这件事只有系统判，玩家不参与，也不是选项。
            // 只走 0/25/50/75/100 五档，满 100 才算达成；只许往上走，不许倒回
            // （模型下一轮又觉得「好像还没办成」，会把已经拿到的进度抹掉）。
            if (!isPinned('desirePct') && !isPinned('desireDone')) {
              const _why = String(o.desireWhy || '').trim().slice(0, 80);
              // 老字段也认：模型偶尔还会按旧格式给 yes/no，当成 100 档处理
              let _tier = null;
              if (o.desirePct !== undefined && o.desirePct !== null && String(o.desirePct).trim() !== '') {
                const _m = String(o.desirePct).match(/\d+/);
                if (_m) {
                  const _n = parseInt(_m[0], 10);
                  if (!isNaN(_n)) {
                    // 落到最近的一档，免得模型给 60、90 这种不在档上的数
                    const _T = [0, 25, 50, 75, 100];
                    _tier = _T.reduce(function (a, b) { return Math.abs(b - _n) < Math.abs(a - _n) ? b : a; }, 0);
                  }
                }
              } else if (o.desireDone !== undefined && o.desireDone !== null) {
                const _dd = String(o.desireDone).trim().toLowerCase();
                if (/^(yes|true|1|是|已完成|完成|达成)$/.test(_dd)) _tier = 100;
                else if (/^(no|false|0|否|未完成|没完成|未达成)$/.test(_dd)) _tier = 0;
              }
              if (_tier !== null) {
                const _curRaw = String(p.desirePct === undefined || p.desirePct === null ? '' : p.desirePct).trim();
                const _cur = _curRaw === '' ? null : Number(_curRaw);
                const _next = (_cur === null || isNaN(_cur)) ? _tier : Math.max(_cur, _tier);
                const _changed = (_cur === null || isNaN(_cur) || _next !== _cur);
                p.desirePct = String(_next);
                p.desireDone = _next >= 100 ? 'yes' : '';
                if (_changed) {
                  p.desireAt = lastFloorIdx();
                  p.desireBy = 'api';
                  if (_why) p.desireWhy = _why;
                } else if (_why && _why !== String(p.desireWhy || '')) {
                  p.desireWhy = _why;   // 档位没变但依据更具体，跟着更新
                }
              }
            }
            // 数值夹紧：模型偶尔给「150」「生命 80」「−5」这类东西
            ['hp', 'sp'].forEach(function (k) {
              if (o[k] === undefined || o[k] === null) return;
              if (isPinned(k)) return;
              const m = String(o[k]).match(/-?\d+/);
              if (!m) return;
              const v = parseInt(m[0], 10);
              if (!isNaN(v)) p[k] = String(Math.max(0, Math.min(100, v)));
            });
            if (o.cond !== undefined && o.cond !== null && !isPinned('cond')) {
              const c = String(o.cond).trim();
              if (c) p.cond = c.slice(0, 8);
            }
          }

          function applySyncResult(o, segs, snap, opts) {
            if (!o || typeof o !== 'object') return;
            if (opts && opts.noDelta) {
              // 重读旧的段落：文字、人物、世界都可以按新素材修正，但气运进度和星币不能再动一次
              o = Object.assign({}, o, { deltas: [], mainQuestDeltas: [], mainQuestProgress: undefined, coinDelta: 0 });
            }
            const p = appState.player;
            // 结算脱离之后的第一轮：AI 写的是「离开那个副本」的戏，里面还有人、还有委托。
            // 那一轮抽回来的剧情字段一律丢掉，别把副本里的人带进主世界的册子。
            try {
              const _si = Array.isArray(segs) && segs.length ? Number(segs[segs.length - 1].idx) : -1;
              const _until = Number(appState.settleUntil);
              if (_until >= 0 && _si >= 0 && _si <= _until) {
                o = Object.assign({}, o, { npcList: [], subs: [], sale: [], lore: null, place: '', scene: '' });
                console.warn('[万界快穿面板] 这一轮是结算戏，剧情字段不入账（只保留时间与星币）');
              } else if (_until >= 0) {
                appState.settleUntil = -1;
              }
            } catch (e) {}
            const backup = JSON.stringify(p);
            // 这一轮还会改 appState 上的这几样：好感账本、显示值、世界概述分档、通关册、选项、001 台词时间。
            // 只备份 player 的话，中途抛错回滚后，星币账本已经记过这笔，下次再涨就不发钱了 —— 一起备份，一起回滚。
            const backupAux = JSON.stringify({
              paid: appState.affinityPaid,
              shown: appState.affinityShown,
              loreAt: appState.loreAt,
              cleared: appState.cleared,
              choices: appState.choices,
              sysLineAt: appState.sysLineAt
            });
            try {
              // ① 这里只写「展示用」的几个字段。
              //    o.world 不再直接写进 p.world —— 那是「副本身份」，只由玩家动作决定（zone）。
              //    抽取器报回来的世界名，一律降级成「此刻所在地」这个地名素材。
              ['status', 'mode', 'relation'].forEach(function (k) {
                if (o[k] === undefined || o[k] === null) return;
                if (isPinned(k)) return;
                const v = String(o[k]).trim();
                if (v) p[k] = v;
              });

              // ② 副本身份：一个字段都不许被这一轮抽取改。只把投影对齐一次，
              //    然后判断抽取器那句地名是不是跟当前副本对不上（对不上就只当「地点」，不改副本）。
              const z = ensureZone();
              const _inInst = z.mode === 'inst';
              const _sameNm = function (a, b) {
                const f = function (s) { return String(s || '').replace(/[\s·・\-—_－（）()【】\[\]：:，,。.、!！?？]/g, ''); };
                const x = f(a), y = f(b);
                if (!x || !y) return !x && !y;
                if (x === y) return true;
                const lo = x.length <= y.length ? x : y;
                const hi = x.length <= y.length ? y : x;
                return hi.indexOf(lo) >= 0 && lo.length >= hi.length * 0.8;
              };
              const _apiWorld = String(o.world === undefined || o.world === null ? '' : o.world).trim();
              const _isHomeWord = !_apiWorld || _apiWorld === '暂未进入副本' || _apiWorld === '原世界';
              if (_inInst) {
                p.world = z.world;
                if (!_isHomeWord && !_sameNm(_apiWorld, z.world)) {
                  // 抽取器把「江城」「云顶会所」这类地点当成了世界名。
                  // 以前这里会判成「换了副本」，然后整份清场：人没了、进度归零、概述换成别处的。
                  // 现在只当地名记下来，并在面板上留一条「要不要按正文改名」的提示，由玩家决定。
                  if (!isPinned('place')) p.place = _apiWorld.slice(0, 24);
                  p._worldMismatch = { api: _apiWorld.slice(0, 40), cur: z.world, at: Date.now() };
                } else {
                  p._worldMismatch = null;
                }
              } else {
                p.world = '暂未进入副本';
                p._worldMismatch = null;
                if (!_isHomeWord && !isPinned('place')) p.place = _apiWorld.slice(0, 24);
              }
              p._lastWorld = _inInst ? z.world : '';

              // ② 之二：写这一轮抽到的剧情字段（被玩家锁住的字段会跳过，见 applyStoryFields）
              applyStoryFields(p, o);

              // ③ 气运进度：逐段增量，每条各自限幅 ±3，再累加
              //    玩家手改并锁住的进度不动：不然刚改完 80，下一轮又被算回 42。
              let cur = parseInt(p.mainQuestProgress, 10);
              if (isNaN(cur)) cur = 0;
              const dl = Array.isArray(o.deltas) ? o.deltas
                : (Array.isArray(o.mainQuestDeltas) ? o.mainQuestDeltas : null);
              if (isPinned('mainQuestProgress')) {
                // 锁住：一个字都不改
              } else if (dl && dl.length) {
                const n = Math.min(dl.length, (segs && segs.length) || dl.length);
                // 逐段限幅 ±3，再按整轮合计限幅 ±3：不管这一轮抽了几段，本轮最多动 3
                let sum = 0;
                for (let i = 0; i < n; i++) {
                  let v = parseInt(dl[i], 10);
                  if (isNaN(v)) v = 0;
                  if (v > 3) v = 3;
                  if (v < -3) v = -3;
                  sum += v;
                }
                if (sum > 3) sum = 3;
                if (sum < -3) sum = -3;
                cur = Math.max(0, Math.min(100, cur + sum));
              } else if (o.mainQuestProgress !== undefined && String(o.mainQuestProgress).trim() !== '') {
                const m2 = String(o.mainQuestProgress).match(/-?\d+/);
                let nx = m2 ? parseInt(m2[0], 10) : NaN;
                if (!isNaN(nx)) {
                  if (nx - cur > 3) nx = cur + 3;
                  if (cur - nx > 3) nx = cur - 3;
                  cur = Math.max(0, Math.min(100, nx));
                }
              }
              const wasDone = parseInt(p.mainQuestProgress, 10) >= 100;
              p.mainQuestProgress = String(cur);
              p.mainQuestReward = cur + '/100';
              // 主线满 100 由面板直接落一笔钱，不等模型口播（模型报的数不可靠）
              // 每个副本只发一次：进度被报低再爬回来不再发，换副本/回家才复位
              let _payoutRound = false;
              if (cur >= 100 && p.mainQuestRewarded === undefined) p.mainQuestRewarded = !!wasDone;
              if (cur >= 100 && !p.mainQuestRewarded) {
                p.mainQuestRewarded = true;
                _payoutRound = true;
                p.coins = String(coinsNum() + 1000);
                try { flashCoins(); } catch (e) {}
                try { showToast('🏅 主线达成，星币 +1000 已入账'); } catch (e) {}
              } else if (cur >= 100) {
                p.mainQuestRewarded = true;
              }

              // ④ 星币：面板才是账本的主人。副 API 只报「这一轮净收支」，绝不报余额，
              //    所以商城扣的钱不会被模型瞎算的余额冲掉，也没法靠报高余额刷币。
              if (o.coinDelta !== undefined && o.coinDelta !== null && String(o.coinDelta).trim() !== '') {
                const md = String(o.coinDelta).match(/-?\d+/);
                if (md) {
                  let d = parseInt(md[0], 10);
                  if (isNaN(d)) d = 0;
                  // 主线达标这轮，奖励已经由面板发过了，模型再报一遍收入就是双计
                  if (_payoutRound && d > 0) d = 0;
                  d = Math.max(-2000, Math.min(2000, d));
                  if (d !== 0) p.coins = String(Math.max(0, coinsNum() + d));
                }
              }
              // ④之二 行囊：只增不减。模型没提到的格子一律保留，空位写回来也不清——
              //    「买到手的就是我的」，玩家自己买的道具不能被一次抽取抹掉
              if (Array.isArray(o.bag) && o.bag.length) {
                const bag = Array.isArray(p.bag) ? p.bag.slice(0, 12) : [];
                while (bag.length < 12) bag.push('空置格');
                o.bag.slice(0, 12).forEach(function (x, i) {
                  const v = String(x === undefined || x === null ? '' : x).trim();
                  if (!v || v === '空置格') return;
                  bag[i] = v;
                });
                p.bag = bag;
              }

              // ⑤ 支线：空数组不清空；按 desc 合并并保留 tag/risk/bornRound；上限 3 条
              if (Array.isArray(o.subs) && o.subs.length) {
                const oldList = Array.isArray(p.subs) ? p.subs : [];
                const merged = o.subs.filter(function (x) { return x && x.desc; }).map(function (ns) {
                  const hit = oldList.filter(function (x) { return x && x.desc === ns.desc; })[0];
                  if (hit && /已完成/.test(String(hit.status || ''))) {
                    return Object.assign({}, hit, { reward: ns.reward || hit.reward, stale: false });
                  }
                  const st2 = normSubStatus(ns.status || (hit && hit.status) || '进行中');
                  if (hit) return Object.assign({}, hit, { status: st2, reward: ns.reward || hit.reward, due: ns.due || hit.due || '', stale: false });
                  return { desc: ns.desc, status: st2, reward: ns.reward || '', due: ns.due || '' };
                });
                oldList.forEach(function (x) {
                  if (!x || merged.some(function (m) { return m.desc === x.desc; })) return;
                  merged.push(Object.assign({}, x, { stale: true }));
                });
                // 已完成的不再占「三条」的名额，排到后面；只裁未完成的，裁掉谁就撤掉谁的注入
                const _done = merged.filter(function (x) { return /已完成/.test(String(x.status || '')); });
                const _act = merged.filter(function (x) { return !/已完成/.test(String(x.status || '')); });
                if (_act.length > 3) {
                  _act.slice(3).forEach(function (x) {
                    if (x && x.tag) { try { uninjectQuestRisk(x.tag); } catch (e) {} }
                  });
                }
                p.subs = _act.slice(0, 3).concat(_done).slice(0, 6);
              }

              // ⑥ 限时货：只追加，不整表替换。整表替换等于把货架刷成模型这一轮想到的那一两件，
              // 玩家刚买走一件、或者上一轮还有货没卖完，都会跟着一起被冲掉。
              if (Array.isArray(o.sale) && o.sale.length) {
                const _now = Date.now();
                const _shelf = (Array.isArray(p.sale) ? p.sale : []).filter(function (x) {
                  return x && x.name && !saleExpired(x);
                });
                // 老档的货没有 bornAt，倒计时就永远不会走。缺的就按现在算起。
                _shelf.forEach(function (x) {
                  if (!Number(x.bornAt)) x.bornAt = _now;
                  // 上架这一刻的世界时间：倒计时从这儿开始，按正文里的日期往后走
                  if (!Number(x.bornWorld)) {
                    const _w = Number(appState._worldNow || 0) || worldStamp(p.date);
                    if (_w) x.bornWorld = _w;
                  }
                });
                const _taken = {};
                _shelf.forEach(function (x) { _taken[x.name] = 1; });
                o.sale.forEach(function (x) {
                  if (!x || !x.name) return;
                  if (_shelf.length >= 6) return;                    // 货架上限六件，满了等旧的过期
                  const nm = String(x.name).trim().slice(0, 12);
                  if (!nm || _taken[nm]) return;                     // 同一个副本不挂重名的货
                  let pr = parseInt(String(x.price === undefined ? '' : x.price).replace(/[^0-9]/g, ''), 10);
                  if (!pr || isNaN(pr)) pr = 200;
                  pr = Math.max(50, Math.min(3000, pr));             // 价格夹紧，别让模型卖三万
                  const ex = String(x.expire || '');
                  // 时长认不出来就给 6 小时，否则这件货永远不过期，货架再也腾不出位置
                  const okEx = /剩余?\s*\d+\s*(分钟|分|小时|时|天)/.test(ex) ? ex.slice(0, 20) : '剩余 3 天';
                  _shelf.push({
                    name: nm,
                    price: String(pr),
                    expire: okEx,
                    desc: String(x.desc || '').trim().slice(0, 60),
                    bornAt: _now,
                    // 记下上架时的世界时间，倒计时按正文的日期走，不按现实分钟走
                    bornWorld: Number(appState._worldNow || 0) || worldStamp(p.date) || 0
                  });
                  _taken[nm] = 1;
                });
                p.sale = _shelf;
              }

              // ⑦ 世界档案（锁定后不再被覆盖）
              // 主世界不建这份档案：它问的是「这个世界哪里烂了、会烂成什么样」，
              // 这问题只对副本成立。以前在主世界也照写，于是原世界里凭空多出一份「病灶/走向」，
              // 看着就像系统把你家当成了要攻略的副本。
              if (_inInst && o.lore && typeof o.lore === 'object' && o.lore.world && !(appState.flags && appState.flags.loreLocked)) {
                // 只有还在同一个世界里，才允许沿用上一轮的场域清单。
                // 刚换过世界就沿用，等于把上一个世界的场域原样搬进新副本，
                // 人就会被安排住进上一个世界的地名里。
                // 场域清单只沿用到「同一个副本」为止。副本没换就一直沿用，换了就等新的一轮重建。
                const _prevZones = (p.lore && Array.isArray(p.lore.zones)) ? p.lore.zones : [];
                p.lore = {
                  world: String(o.lore.world || '').trim(),
                  fault: String(o.lore.fault || '').trim(),
                  end: String(o.lore.end || '').trim(),
                  zones: (Array.isArray(o.lore.zones) && o.lore.zones.length)
                    ? o.lore.zones.map(function (z) { return String(z || '').trim(); }).filter(Boolean).slice(0, 10)
                    : _prevZones
                };
                // 按世界名分档存一份，回家再回来时概述还在
                if (!appState.loreAt) appState.loreAt = {};
                const _lw = _inInst ? String(z.world || '__inst') : '__home';
                appState.loreAt[String(worldIdOf(_lw, true) || '__home')] = p.lore;
              }

              // ⑧ 人物册：按名字合并，本轮没提到的不删，只标 stale；上限 8
              const _curFloor = (Array.isArray(segs) && segs.length) ? Number(segs[segs.length - 1].idx) : -1;
              if (Array.isArray(o.npcList) && o.npcList.length) {
                const oldN = Array.isArray(p.npcList) ? p.npcList : [];
                const byName = {}, order = [];
                oldN.forEach(function (n) {
                  if (!n || !n.name) return;
                  const clean = sanitizeNpc(n);
                  if (!clean || !clean.name) return;
                  byName[clean.name] = clean; order.push(clean.name);
                });
                const _oldNames = {};
                oldN.forEach(function (n) { if (n && n.name) _oldNames[n.name] = 1; });
                const mentioned = {};
                o.npcList.forEach(function (n) {
                  if (!n || !n.name) return;
                  const clean = sanitizeNpc(n);
                  if (!clean || !clean.name || !String(clean.tag || '').trim()) return;
                  // 名字必须一字不差才算同一个人。名字像不算——两个人可能真的就叫这种名。
                  mentioned[clean.name] = 1;
                  if (!byName[clean.name]) order.push(clean.name);
                  // 空值不覆盖旧值：这一轮没抽到的字段沿用上一次，绝不因为漏抽就把标签、身份、牵绊冲没
                  const _prev = byName[clean.name] || {};
                  const _merged = Object.assign({}, _prev);
                  Object.keys(clean).forEach(function (k) {
                    const v = clean[k];
                    if (v === undefined || v === null) return;
                    if (typeof v === 'string' && v.trim() === '' && String(_prev[k] || '').trim() !== '') return;
                    _merged[k] = v;
                  });
                  // 记下他是在哪一楼登场的：删楼时按这个楼层把他撤掉，
                  // 而不是靠「名字还在不在别处被提起」——那样永远撤不掉。
                  if (_prev.sinceIdx === undefined) _merged.sinceIdx = _curFloor;
                  else _merged.sinceIdx = _prev.sinceIdx;
                  // 好感只认历史最高：跌了不退，涨回去不重发
                  ['affinity'].forEach(function (k) {
                    const a = parseInt(_prev[k], 10), b = parseInt(clean[k], 10);
                    if (!isNaN(a) && !isNaN(b) && a > b) _merged[k] = String(a);
                  });
                  byName[clean.name] = _merged;
                });
                // 本轮出现的先占位，老的没人提就往后排，满 8 个时先淘汰长期不出现的
                const freshList = order.filter(function (k) { return mentioned[k]; }).map(function (k) { return byName[k]; });
                const staleList = order.filter(function (k) { return !mentioned[k]; }).map(function (k) { return byName[k]; });
                p.npcList = freshList.map(function (n) { return Object.assign({}, n, { stale: false }); })
                  .concat(staleList.map(function (n) { return Object.assign({}, n, { stale: true }); }))
                  .filter(function (n) { return n && n.name; })
                  .filter(function (n) {
                    const dup = this.find(function (x) { return x !== n && x.name === n.name; });
                    if (dup) {
                      Object.keys(n).forEach(function (k) { if (n[k] !== undefined && n[k] !== '') dup[k] = n[k]; });
                      return false;
                    }
                    this.push(n); return true;
                  }, [])
                  .slice(0, 8);

                // 万人迷光环：除伪主角外，每个人第一次露面，好感直接 +20，一个人一辈子只加一次。
                // 用 npc 自己的 _halo 记，出副本再进来不会重算。
                try {
                  const haloOn = !!(appState.flags && appState.flags.halo && appState.flags.haloOn !== false);
                  if (haloOn) {
                    let _haloWho = 0;
                    p.npcList.forEach(function (n) {
                      if (!n || !n.name || n._halo) return;
                      if (String(n.tag || '').indexOf('伪主角') >= 0) return;
                      const cur = parseInt(n.affinity, 10) || 0;
                      n.affinity = String(Math.min(100, cur + 20));
                      n._halo = 1;
                      _haloWho++;
                    });
                    if (_haloWho) { try { showToast('👑 光环生效：' + _haloWho + ' 个人第一眼就对你上心'); } catch (e) {} }
                  }
                } catch (e) {}

                // 册子上新添了人：这一轮让 001 念一句，不用玩家自己去翻册子
                try {
                  // 每轮重算：这轮没有新人就不再挂这句
                  p._likedNew = [];
                  const _fresh = p.npcList.filter(function (n) {
                    if (!n || !n.name || _oldNames[n.name]) return false;
                    return String(n.tag || '').indexOf('伪主角') < 0;
                  });
                  if (_fresh.length) {
                    p._likedNew = _fresh.slice(0, 3).map(function (n) {
                      return n.name + '（好感 ' + (parseInt(n.affinity, 10) || 0) + '/100）';
                    });
                  }
                } catch (e) {}

                // 好感结算：1 点好感 = 1 星币。只付增量、只认历史最高，跌了不退、涨回去也不补发。
                if (!appState.affinityPaid || typeof appState.affinityPaid !== 'object') appState.affinityPaid = {};
                if (!appState.affinityShown || typeof appState.affinityShown !== 'object') appState.affinityShown = {};
                let _likeGain = 0, _likeWho = '';
                p.npcList.forEach(function (n) {
                  if (!n || !n.name) return;
                  if (String(n.tag || '').indexOf('伪主角') >= 0) { appState.affinityShown[n.name] = 0; return; }
                  let cur = parseInt(n.affinity, 10);
                  if (isNaN(cur)) cur = 0;
                  cur = Math.max(0, Math.min(100, cur));
                  const paid = parseInt(appState.affinityPaid[n.name], 10) || 0;
                  if (cur > paid) {
                    _likeGain += (cur - paid);
                    _likeWho = n.name;
                    appState.affinityPaid[n.name] = cur;
                  }
                  appState.affinityShown[n.name] = cur;
                });
                if (_likeGain > 0) {
                  p.coins = String(Math.max(0, coinsNum() + _likeGain));
                  try { flashCoins(); } catch (e) {}
                  try { showToast('💗 ' + _likeWho + ' 好感 +' + _likeGain + '，星币 +' + _likeGain); } catch (e) {}
                }
              }

              // ⑨ 001 的性格与一句吐槽
              if (o.sys && typeof o.sys === 'object') {
                p.sys = Object.assign({ code: '001', persona: '毒舌' }, p.sys || {});
                if (o.sys.persona && !p.sys.personaLocked) p.sys.persona = String(o.sys.persona).trim();
                delete p.sys.score; delete p.sys.violation;
                if (o.sys.sysLine !== undefined && o.sys.sysLine !== null) {
                  const _sl = String(o.sys.sysLine).trim().slice(0, 120);
                  if (_sl) { p.sys.sysLine = _sl; appState.sysLineAt = Date.now(); }
                }
              }

              // ⑩ 通关档案：走现成的 mergeCleared（去重 / 更新 / 上限 30）
              if (Array.isArray(o.cleared) && o.cleared.length) mergeCleared(o.cleared);

              // ⑪ 选项：有就换，空就保留上一批（总比空着好）
              if (Array.isArray(o.choices)) {
                const list = o.choices.filter(function (x) { return x && x.act; }).slice(0, 3).map(function (x) {
                  return { act: String(x.act).trim(), dir: String(x.dir || '').trim() };
                });
                if (list.length) appState.choices = list;
              }

              saveState();
              try { syncLoreInjection(); } catch (e) {}
            } catch (e) {
              // 任何一处炸了都整块回滚，避免「写了一半 + 下轮重试又加一遍」
              try { appState.player = JSON.parse(backup); } catch (e2) {}
              try {
                const a = JSON.parse(backupAux);
                appState.affinityPaid = a.paid;
                appState.affinityShown = a.shown;
                appState.loreAt = a.loreAt;
                appState.cleared = a.cleared;
                appState.choices = a.choices;
                appState.sysLineAt = a.sysLineAt;
              } catch (e3) {}
              throw e;
            }
          }

          // 每轮 AI 回复结束后自动抽一次。原生酒馆用 ctx.eventSource，酒馆助手用 eventOn。
          function installAutoSync() {
            try {
              ['__whAutoSync', '__whAutoSwipe'].forEach(function (k) {
                if (hostWin[k]) {
                  try { if (typeof hostWin.eventRemove === 'function') hostWin.eventRemove(hostWin[k]); } catch (e) {}
                  hostWin[k] = null;
                }
              });

              const handler = function () {
                try {
                  const ctx = getSTContext();
                  const arr = ctx && Array.isArray(ctx.chat) ? ctx.chat : null;
                  if (arr && arr.length) {
                    const lm = arr[arr.length - 1];
                    if (lm && lm.is_user) return;
                  }
                } catch (e) {}
                setTimeout(function () { try { autoSync({}); } catch (e) {} }, 1200);
              };

              const swipeHandler = function (arg) {
                try {
                  const s = ensureSyncState();
                  const all = chatSegments();
                  if (!all.length) return;
                  // 事件带了楼层号就用它，比猜「最后一条」准
                  const _argIdx = Number(arg);
                  const _idx = (isFinite(_argIdx) && _argIdx >= 0) ? _argIdx : all[all.length - 1].idx;
                  // 这一版之前算过就直接取那份结果，一个字都不用重算
                  try {
                    const _cur = all.filter(function (x) { return x.idx === _idx; })[0];
                    // 跟 collectNewSegments 用同一套清洗，不然指纹对不上，缓存永远不命中
                    const _clean = _cur ? stripThink(String(_cur.text))
                      .replace(/<wh_panel>[\s\S]*?<\/wh_panel>/gi, '')
                      .replace(/\[WH_PANEL\][\s\S]*?\[\/WH_PANEL\]/gi, '')
                      .replace(/^[ \t]*CHOICE[ \t]*[|｜].*$/gim, '')
                      .trim() : '';
                    const _sig = _clean ? textSig(_clean) : '';
                    const vc = s.verCache || {};
                    const hit = _sig ? vc[String(_idx) + '|' + _sig] : null;
                    if (hit && hit.p) {
                      const _obj = JSON.parse(hit.p);
                      const pp = appState.player;
                      Object.keys(pp).forEach(function (k) { if (!(k in _obj)) delete pp[k]; });
                      Object.assign(pp, _obj);
                      if (hit.paid) appState.affinityPaid = JSON.parse(hit.paid);
                      if (hit.shown) appState.affinityShown = JSON.parse(hit.shown);
                      if (hit.loreAt) appState.loreAt = JSON.parse(hit.loreAt);
                      if (hit.cleared) appState.cleared = JSON.parse(hit.cleared);
                      if (hit.choices) appState.choices = JSON.parse(hit.choices);
                      s.lastIdx = Math.max(Number(s.lastIdx) || 0, _idx);
                      saveState();
                      try { renderAllViews(); } catch (e) {}
                      showToast('这一版之前算过，直接用上次的结果');
                      return;
                    }
                  } catch (e) {}
                  // 滑的是很靠前的老楼时别倒游标：那会把后面十几楼全部重抽一遍，账就乱了
                  if (_idx < Number(s.lastIdx || 0) - 1) {
                    showToast('这一楼已经翻过去了，滑动不重算');
                    return;
                  }
                  // 重 roll：这一楼换了个版本，之前从这一楼抽出来的东西（人、好感、钱、进度）全部作废，
                  // 回到抽它之前的样子，再拿新版本重抽一遍。两个版本来回滑，册子上始终只有当前这一版。
                  let _rolled = false;
                  try {
                    const bm = s.beforeSnap;
                    const saved = bm && bm[String(_idx)];
                    if (saved) {
                      const _raw = JSON.parse(saved);
                      // 老存档里这份快照只存了 player，没有好感付账表；两种都认
                      const obj = (_raw && _raw.p) ? _raw.p : _raw;
                      const pp = appState.player;
                      Object.keys(pp).forEach(function (k) { if (!(k in obj)) delete pp[k]; });
                      Object.assign(pp, obj);
                      if (_raw && _raw.paid) appState.affinityPaid = JSON.parse(JSON.stringify(_raw.paid));
                      if (_raw && _raw.shown) appState.affinityShown = JSON.parse(JSON.stringify(_raw.shown));
                      if (_raw && _raw.loreAt) appState.loreAt = JSON.parse(JSON.stringify(_raw.loreAt));
                      if (_raw && _raw.cleared) appState.cleared = JSON.parse(JSON.stringify(_raw.cleared));
                      if (_raw && _raw.choices) appState.choices = JSON.parse(JSON.stringify(_raw.choices));
                      _rolled = true;
                      saveState();
                      try { renderAllViews(); } catch (e) {}
                    }
                  } catch (e) {}
                  s.lastIdx = Math.max(-1, _idx - 1);
                  saveState();
                  if (_rolled) showToast('这一楼换了版本，已退回上一次的结果重新读');
                  setTimeout(function () { try { autoSync({}); } catch (e) {} }, 1200);
                } catch (e) {}
              };

              // 删楼不用等下一轮正文：删完立刻对账，面板当场退回该有的样子。
              // 这是玩家最常做、也最容易「看起来坏了」的动作（删了不爽的剧情，面板还挂着）。
              const deleteHandler = function () {
                setTimeout(function () {
                  try {
                    reconcileToFloors(chatSegments());
                    try { selfHealInstanceFlag(); } catch (e) {}
                    updateSyncWarn();
                    renderAllViews();
                  } catch (e) { console.warn('[万界快穿面板] 删楼对账失败', e); }
                }, 60);
              };

              // ① 原生酒馆（不装酒馆助手也走这条）
              let boundNative = false;
              try {
                const ctx = getSTContext();
                const ET = ctx && ctx.event_types;
                if (ctx && ctx.eventSource && typeof ctx.eventSource.on === 'function' && ET) {
                  if (ET.MESSAGE_RECEIVED) { ctx.eventSource.on(ET.MESSAGE_RECEIVED, handler); boundNative = true; }
                  if (ET.MESSAGE_SWIPED) { ctx.eventSource.on(ET.MESSAGE_SWIPED, swipeHandler); }
                  if (ET.MESSAGE_DELETED) { ctx.eventSource.on(ET.MESSAGE_DELETED, deleteHandler); }
                  if (ET.GENERATION_DELETED) { ctx.eventSource.on(ET.GENERATION_DELETED, deleteHandler); }
                }
              } catch (e) {}

              // ② 酒馆助手（有就再挂一份，重复触发被 busy + 游标挡掉）
              try {
                const EV = hostWin.tavern_events || {};
                if (typeof hostWin.eventOn === 'function' && EV.MESSAGE_RECEIVED) {
                  hostWin.__whAutoSync = hostWin.eventOn(EV.MESSAGE_RECEIVED, handler);
                  if (EV.MESSAGE_SWIPED) hostWin.__whAutoSwipe = hostWin.eventOn(EV.MESSAGE_SWIPED, swipeHandler);
                  if (EV.MESSAGE_DELETED) hostWin.eventOn(EV.MESSAGE_DELETED, deleteHandler);
                  boundNative = true;
                }
              } catch (e) {}

              if (!boundNative) console.warn('[万界快穿面板] 没拿到任何事件总线，面板不会自动更新（手动 ↻ 仍可用）');
            } catch (e) {}
          }

          // v0.5.0：手动「同步面板」= 立即补抽一次（平时每轮自动跑，这个是兜底）
          function refreshAllByAPI() {
            const cfg = getActiveApi();
            if (!cfg || !cfg.base || !cfg.key || !cfg.model) {
              showToast('⚠️ 还没配置副 API，去「设置」里填一套');
              switchTab('settings');
              return;
            }
            autoSync({ manual: true });
          }


          // 按当前正文把人物册整份重算：清空册子、清空游标与指纹，从第一楼开始重新读。
          // 删楼删得不干净、或者册子上挂着一堆来历不明的旧人时，这是唯一能一次弄干净的办法。
          // 会连着调几次副 API（每批最多 8 楼），所以只在你亲手点的时候跑。
          function rebuildRoster() {
            const cfg = getActiveApi();
            if (!cfg || !cfg.base || !cfg.key || !cfg.model) {
              showToast('⚠️ 还没配置副 API，去「设置」里填一套');
              switchTab('settings');
              return;
            }
            const p = appState.player;
            p.npcList = [];
            appState.affinityShown = {};
            appState.affinityPaid = {};
            try {
              const s0 = ensureSyncState();
              s0.seen = [];
              s0.lastIdx = -1;
              s0.lastCount = -1;
              s0.floorSnap = {};
              s0.verCache = {};
              s0.verOrder = [];
              s0._snapFloor = -1;
            } catch (e) {}
            saveState();
            renderAllViews();
            showToast('开始按当前正文重算人物册，可能要跑几轮…');
            let guard = 0;
            const step = function () {
              guard += 1;
              if (guard > 30) { showToast('重算跑完一轮，还差就再点一次'); renderAllViews(); return; }
              const all0 = chatSegments();
              const mx = all0.length ? all0[all0.length - 1].idx : -1;
              if (ensureSyncState().lastIdx >= mx) {
                showToast('✅ 人物册已按当前正文重算完');
                renderAllViews();
                return;
              }
              autoSync({ manual: false }).then(function (ok) {
                const now = ensureSyncState().lastIdx;
                const all1 = chatSegments();
                const m2 = all1.length ? all1[all1.length - 1].idx : -1;
                if (ok && now < m2) step();
                else { showToast('✅ 人物册已按当前正文重算完'); renderAllViews(); }
              }).catch(function () { showToast('重算中断，检查副 API 后再点一次'); });
            };
            step();
          }

          // 进新世界的第一件事不是等正文，而是先把骨架定下来：
          // 我方在这个世界叫什么、什么身份，这个世界本来有哪些人、谁是伪主角、谁是原主角。
          // 定完就存在册子上（met=0，正文不写他们），玩家照着这张表决定谁先出场。
          function generateWorldCast(world, genre, custom) {
            const cfg = getActiveApi();
            if (!cfg || !cfg.base || !cfg.key || !cfg.model) return Promise.resolve(false);
            const sys = '你是快穿语C的选角设定师。玩家即将进入一个世界，正文还没开始写。' +
              '请先把这个世界的骨架定下来，只输出一个 JSON 对象，不要解释，不要代码块。\n' +
              '结构：{"me":{"name":"","title":""},"partner":{"name":"","title":""}}\n' +
              'me：{{user}} 在这个世界的姓名，以及长期成立的身份（家世、职业、位置）。当场的座位、场合身份不算。\n' +
              'partner：跟随穿越的那位在这个世界的姓名与长期身份。\n' +
              '名字要是这个世界真的会有的名字，别用现代公司职务套古代。\n' +
              '所有名字、职务、规矩都必须属于这个世界的时代与题材。';
            const user = '【世界】' + world + '\n【原作类型】' + (genre || '原创') +
              (custom ? '\n【玩家给的世界设定】' + custom : '');
            showToast('正在定你这一世的身份…');
            return callSecondaryAPI([
              { role: 'system', content: sys },
              { role: 'user', content: user }
            ], 1200).then(function (text) {
              let o = extractJson(text);
              if (!o || typeof o !== 'object') return false;
              const p = appState.player;
              // 先落暂存：这一轮正文还没回来，世界切换会把当前身份清干净，
              // 直接写进 player 等于白写。切到这个世界的那一刻再从暂存装进去。
              appState.pendingCast = {
                world: String(world || ''),
                me: { name: String((o.me && o.me.name) || '').trim(), title: String((o.me && o.me.title) || '').trim() },
                partner: { name: String((o.partner && o.partner.name) || '').trim(), title: String((o.partner && o.partner.title) || '').trim() }
              };
              saveState();
              showToast('✅ 这一世的身份定了：' + (appState.pendingCast.me.name || '待正文确认'));
              return true;
            }).catch(function () { return false; });
          }

          function refreshCommissions() {
            const cfg = getActiveApi();
            if (!cfg) {
              if (!appState.player.world || appState.player.world === '暂未进入副本') {
                showToast('📌 还没进入副本，没有可接委托');
                return;
              }
              // 没有副API就不刷新，绝不往对话里塞东西
              showToast('⚠️ 未配置副 API，委托暂时刷不了');
              return;
            }
            if (!appState.player.world || appState.player.world === '暂未进入副本') {
              showToast('📌 还没进入副本，没有可接委托');
              return;
            }
            const ctx = buildContextText(8);
            const sys = '你是快穿世界的委托生成器。根据当前副本题材、玩家身份与最近剧情，生成 3 条玩家现在就能去做的支线委托，三条各占一个档位，顺序固定为：顺手、狗血、风浪越大鱼越大。\n' +
              '【三档性格】\n' +
              '1) 顺手：中规中矩的正常差事——跑腿、递话、打听、找东西、送货、参加比赛、做出某个成果、开通某条通道。风险低，60~100 星币。\n' +
              '2) 狗血：专门折腾人和人的关系，100~150 星币。严禁写成正经危机、苦情戏或生死抉择，也不许安排黑帮追杀、绑架勒索这类外部凶险。\n' +
              '3) 风浪越大鱼越大：玩家接之前看不到内容，所以它必须极端——要么荒诞到离谱，要么难到要命，绝不能中规中矩。150~200 星币。\n' +
              '【硬性要求】\n' +
              'A. 必须属于当前世界的题材体系，禁止跨题材；\n' +
              'B. 必须接得上最近发生的事，落到具体的人、地点、物件上；\n' +
              'C. 只写表面引线与可延展方向，不许提前写出完整因果或最终结局，留白给正文去演；\n' +
              'D. 不许写"三年内达到某境界"这类无法在当下执行的目标；\n' +
              'E. 不许为了制造危机硬塞脱离基调的东西（阴谋论、第三方勒索、黑白两道追查、强行工具人化），角色行为必须符合各自日常逻辑；\n' +
              'F. 标题不超过 14 字，不要用书名号。\n' +
              '只输出 JSON 数组，不要解释，元素结构：{"diff":"顺手|狗血|风浪越大鱼越大","title":"标题","detail":"做什么、找谁、去哪、时限，一句话说清","reward":数字,"expire":"本幕内有效"}';
            const user = '【当前副本】' + appState.player.world + '\n【我的身份】' + appState.player.userMask + '\n【当前场景】' + appState.player.scene + '\n【同场NPC】' + appState.player.npcs + '\n【最近剧情】\n' + (ctx || '（无）');

            setSyncBusy(true);
            showToast('🔍 你在附近打听了一圈消息…');
            callSecondaryAPI([
              { role: 'system', content: sys },
              { role: 'user', content: user }
            ], 900).then(function (text) {
              let arr = extractJson(text);
              if (arr && !Array.isArray(arr) && Array.isArray(arr.pool)) arr = arr.pool;
              if (!Array.isArray(arr) || !arr.length) throw new Error('返回内容不是委托数组');
              appState.player.pool = arr.slice(0, 3).map(function (x) {
                return {
                  title: x.title || x.name || '未知委托',
                  diff: x.diff || x.difficulty || '顺手',
                  detail: x.detail || x.desc || '',
                  reward: String(x.reward || '150'),
                  expire: x.expire || '本幕内有效',
                  risk: '',
                  bornRound: Number(appState.player.round || 0)
                };
              });
              saveState();
              renderAllViews();
              showToast('📜 消息很杂，但有三个值得跑一趟');
            }).catch(function (err) {
              console.warn('[快穿面板] 刷新委托失败', err);
              showToast('⚠️ 刷新失败：' + (err && err.message ? err.message : '未知错误'));
            }).then(function () {
              setSyncBusy(false);
            });
          }

          function isBigQuest(diff) {
            return /风浪越大鱼越大|搏命/.test(String(diff || ''));
          }

          function rollRisk() {
            const r = Math.random();
            if (r < 0.45) return '无事';
            if (r < 0.80) return '小险';
            return '大凶';
          }

          function injectQuestRisk(tag, risk) {
            if (!tag || !risk) return false;
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (!th || typeof th.injectPrompt !== 'function') return false;
              th.injectPrompt({
                id: 'wh-risk-' + tag,
                role: 'system',
                position: 'in_chat',
                depth: 0,
                should_scan: false,
                content: '【委托风险·内部信息，不得向玩家透露】本次支线的真实风险等级为「' + risk + '」。请据此安排后续遭遇与代价：无事＝多半虚惊一场，顺利推进；小险＝有波折，可能要付出金钱、人情或一点伤；大凶＝极度凶险，随时可能重伤、失去重要之物、暴露身份甚至濒死。风险要自己从剧情里长出来。'
              });
              return true;
            } catch (e) { return false; }
          }

          function injectLore() {
            try {
              const p = appState.player;
              const lore = p.lore || {};
              // 还没遇上的人不进上下文：写进去等于提前把剧情告诉模型，它会照着去偶遇
              const people = (Array.isArray(p.npcList) ? p.npcList : []).filter(function (n) {
                return n && n.name && String(n.met) !== '0';
              });
              // 以前靠 lore.world 判断「有没有东西可注入」，现在世界概述不再进注入了，
              // 改成只要人在副本里就得注入（副本名、身份、执念都在这里）。
              if (!String(zoneWorld() || '').trim() && !people.length) return false;
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (!th || typeof th.injectPrompt !== 'function') return false;
              let txt = '【本副本恒定设定·每轮照此演绎，不得改动】\n';
              // 这几样只存在面板里，正文和世界书里都没有。前楼被隐藏之后主模型手里就只剩这一份，
              // 所以「哪个副本、什么模式、跟谁什么关系、双方在这个世界叫什么」必须写死在这里。
              // 副本名只认 zone（进副本那一刻定下的那个），不认抽取器这一轮报的地名。
              // 两处不一致时，注入里写的是这个，面板上显示的是这个，模型就不会被两套说法拉扯。
              const _cn = String(zoneWorld() || p.world || '').trim();
              const _mdRaw = String(p.mode || '').trim();
              const _rl = String(p.relation || '').trim();
              // 面板上的「模式A·双人同穿」这类代号是给玩家看的选项名，不是故事里的说法。
              // 直接塞给模型，它就会在正文里写「我们是模式A双人同穿」。这里换成一句人话。
              const _mdMap = {
                '模式A·双人同穿': '两个人都带着原世界的记忆，各自用这个世界的身份行事，可以分开行动再汇合。',
                '模式B·单人清醒': '你带着原世界的记忆，他是这个世界土生土长的人，有自己的原本生活。',
                '模式C·双双洗牌': '两个人的旧记忆都被封住，先当这个世界的人活着，到某个节点才会解封。'
              };
              const _mdTxt = _mdMap[_mdRaw] || '';
              if (_cn) txt += '【当前副本】《' + _cn + '》\n';
              const _pl = String(p.place || '').trim();
              if (_pl && _pl !== _cn) txt += '【此刻所在】' + _pl + '（这是副本里的地点，不是副本名）\n';
              if (_rl) txt += '【你与搭档】在这个世界的关系：' + _rl + '\n';
              if (_mdTxt) txt += '【你与搭档】' + _mdTxt + '\n';
              const _me = [], _ta = [];
              if (p.userMask) _me.push('叫' + p.userMask);
              if (p.userMaskTitle) _me.push('身份是' + p.userMaskTitle);
              if (_me.length) txt += '【我】在这个世界' + _me.join('，') + '。\n';
              // 搭档在这个世界的名字，只在「他确实在册子上」时才注入。
              // 否则会出现死结：人被删了，注入还天天告诉模型他叫这个名字，
              // 模型就一直写他，正文里就永远有他，核名就永远撤不掉。
              const _taInBook = (function () {
                const nm = String(p.charMask || '').trim();
                if (!nm) return false;
                return (Array.isArray(p.npcList) ? p.npcList : []).some(function (x) {
                  return String((x && x.name) || '').trim() === nm;
                });
              })();
              if (p.charMask && _taInBook) _ta.push('叫' + p.charMask);
              if (p.charMaskTitle && _taInBook) _ta.push('身份是' + p.charMaskTitle);
              if (_ta.length) txt += '【搭档】在这个世界' + _ta.join('，') + '。\n';
              // 原主执念每轮都带上，连判定一起带：不然主模型前楼被折叠之后就不记得还有这回事，
              // 玩家也不知道自己算完成了没有。
              if (p.desire && p.desire !== '未明') {
                txt += '【原主执念】' + p.desire + '\n';
                const _dd = String(p.desireDone || '');
                const _dw = String(p.desireWhy || '').trim();
                if (_dd === 'yes') {
                  txt += '【执念状态】已了结' + (_dw ? '（依据：' + _dw + '）' : '') + '\n';
                } else if (_dd === 'no') {
                  txt += '【执念状态】未了结' + (_dw ? '（依据：' + _dw + '）' : '') + '\n';
                } else {
                  txt += '【执念状态】未判定\n';
                }
              }
              // 规则不在这里复述：时间、术语、支线、出场、人物位次、播报格式都写在世界书里了，
              // 同一件事说两遍，模型只会挑一份执行，另一份变成互相打架的指令。这里只放世界书里没有的数据。
              try {
                const _ln = Array.isArray(p._likedNew) ? p._likedNew : [];
                if (_ln.length) {
                  txt += '【播报】新人进册：' + _ln.join('、') + '\n';
                }
              } catch (e) {}
              // 这三行是格式的一部分，不能删。里面填的必须是变量（p.lore 每轮从本副本读到的值），
              // 一旦某个副本的值错了，要改的是值，不是格式。
              if (lore.world) txt += '世界：' + lore.world + '\n';
              if (lore.fault) txt += '病灶：' + lore.fault + '\n';
              if (lore.end) txt += '走向：' + lore.end + '\n';
              if (Array.isArray(lore.zones) && lore.zones.length) {
                txt += '场域：' + lore.zones.join('、') + '\n';
                txt += '边界：这个世界的人和地就在上面这些里面。别处的人、别处的地名、别处的住处不许搬进来，这个世界的人也不住别处。\n';
              }
              txt += '\n';
              const _line = function (n) {
                const bits = [String(n.tag || ''), n.role, n.state, n.location].filter(Boolean).join('｜');
                return '人物 ' + (n.name || '') + '：' + bits + (n.note ? '｜' + n.note : '') +
                  (n.persona ? '｜脾性 ' + n.persona : '') +
                  (n.want ? '｜想要 ' + n.want : '') +
                  (n.attitude ? '｜对你 ' + n.attitude : '') +
                  (n.plan ? '｜接下来 ' + n.plan : '') +
                  (n.secret ? '｜暗处 ' + n.secret : '');
              };
              if (people.length) txt += '\n【已遇上的人】\n' + people.slice(0, 8).map(_line).join('\n') + '\n';

              th.injectPrompt({
                id: 'wh-lore',
                role: 'system',
                position: 'in_chat',
                depth: 0,
                should_scan: false,
                content: txt
              });
              return true;
            } catch (e) { return false; }
          }

          function uninjectLore() {
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (th && typeof th.uninjectPrompt === 'function') th.uninjectPrompt('wh-lore');
            } catch (e) {}
          }
          // 注入的唯一开关：在副本里才注入，回主世界立刻收回，别把上个副本的设定带回家
          // 001 的口吻是玩家在面板上选的，主模型看不到面板，必须单独告诉它一句
          function injectPersona() {
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (!th || typeof th.injectPrompt !== 'function') return false;
              const persona = String((appState.player.sys && appState.player.sys.persona) || '毒舌');
              th.injectPrompt({
                id: 'wh-persona',
                role: 'system',
                position: 'in_chat',
                depth: 1,
                should_scan: false,
                content: '001 当前口吻：「' + persona + '」。系统说话照这个口吻，其余一切照旧。'
              });
              return true;
            } catch (e) { return false; }
          }

          function syncLoreInjection() {
            const p = appState.player;
            try { injectPersona(); } catch (e) {}
            if (zoneMode() === 'inst') { injectLore(); return; }
            uninjectLore();
          }


          function uninjectQuestRisk(tag) {
            if (!tag) return;
            try {
              const th = hostWin.TavernHelper || window.TavernHelper;
              if (th && typeof th.uninjectPrompt === 'function') th.uninjectPrompt('wh-risk-' + tag);
            } catch (e) {}
          }

          function acceptCommission(idx) {
            const p = appState.player;
            const item = p.pool[idx];
            if (!item) return;
            const activeSubs = (Array.isArray(p.subs) ? p.subs : []).filter(function (s) {
              return s && !s.stale && !/已完成|已过期/.test(String(s.status || ''));
            }).length;
            if (activeSubs >= 3) {
              showToast('⚠️ 已接支线最多三条，先完成或放弃一条');
              return;
            }
            const big = isBigQuest(item.diff);
            const risk = big ? rollRisk() : '';
            p.qseq = Number(p.qseq || 0) + 1;
            const tag = 'q' + p.qseq;
            const sub = {
              desc: item.title || (big ? '风浪越大鱼越大' : '未命名委托'),
              status: '进行中',
              reward: item.reward + '星币',
              detail: item.detail || '',
              diff: item.diff || '',
              risk: risk,
              tag: tag,
              bornRound: Number(p.round || 0)
            };
            p.subs.push(sub);
            p.pool.splice(idx, 1);

            let body = '[接取委托]\n[内容]: ' + sub.desc + '\n' +
              (item.diff ? '[档位]: ' + item.diff + '\n' : '') +
              (sub.detail ? '[详情]: ' + sub.detail + '\n' : '').replace(/\n$/, '');
            addPending(body, tag);
            if (risk) injectQuestRisk(tag, risk);

            saveState();
            renderAllViews();
            showToast(big ? ('✅ 已接下：' + sub.desc + '，风浪已起，自己保重') : ('✅ 已接下：' + sub.desc));
          }

          function dropCommission(idx) {
            const p = appState.player;
            const item = p.subs[idx];
            if (!item) return;
            p.subs.splice(idx, 1);
            const tag = item.tag || '';
            const revoked = tag ? removePendingByTag(tag) : false;
            uninjectQuestRisk(tag);
            if (revoked) {
              showToast('🗑 已取消，还没发出去的同步也一并撤回了');
            } else {
              addPending('[放弃委托]\n[内容]: ' + item.desc + '\n[后续]: 这条线就此作罢，不必再推进', 'drop-' + (tag || item.desc));
              showToast('已放弃：' + item.desc);
            }
            saveState();
            renderAllViews();
          }

          // 每收到一条 AI 回复，轮数 +1；委托在抽屉里超过 20 轮自动下架
          function installRoundTick() {
            try {
              if (hostWin.__whRoundTick) {
                try { if (typeof hostWin.eventRemove === 'function') hostWin.eventRemove(hostWin.__whRoundTick); } catch (e) {}
                hostWin.__whRoundTick = null;
              }
              const tick = function () {
                // 不开副 API 也要认命令：玩家自己敲 [进入新副本] 就该进去，雷达跟着亮/灭。
                try { applyZoneCommandsFromChat(); } catch (e) {}
                try {
                  const p = appState.player;
                  p.round = Number(p.round || 0) + 1;
                  if (Array.isArray(p.pool) && p.pool.length) {
                    const before = p.pool.length;
                    p.pool = p.pool.filter(function (q) {
                      return (p.round - Number(q.bornRound || 0)) <= 20;
                    });
                    if (p.pool.length !== before) showToast('🕸 有委托在抽屉里放馊了，已经下架');
                  }
                  // 面板变动走隐藏注入：AI 这一轮回完就说明它已经看到了，清空并摘下注入
                  try {
                    if (appState.pending && appState.pending.length) {
                      appState.pending = [];
                      try { saveState(); } catch (e) {}
                    }
                    uninjectPendingPrompt();
                  } catch (e) {}
                  try { maybeSpecialMission(); } catch (e) {}
                  saveState();
                  renderAllViews();
                } catch (e) {}
              };
              // 先绑酒馆原生事件；没有再退回酒馆助手。都没有就算了，别让轮次恒为 0 还静默
              let bound = false;
              try {
                const ctx = getSTContext();
                const ET = ctx && ctx.event_types;
                if (ctx && ctx.eventSource && typeof ctx.eventSource.on === 'function' && ET && ET.MESSAGE_RECEIVED) {
                  ctx.eventSource.on(ET.MESSAGE_RECEIVED, tick);
                  bound = true;
                }
              } catch (e) {}
              const EV = hostWin.tavern_events || {};
              if (!bound && EV.MESSAGE_RECEIVED && typeof hostWin.eventOn === 'function') {
                hostWin.__whRoundTick = hostWin.eventOn(EV.MESSAGE_RECEIVED, tick);
                bound = true;
              }
              if (!bound) console.warn('[万界快穿面板] 没拿到事件总线，轮次/特派不会推进');
            } catch (e) {}
          }

          // 官方特派：只能由代码阈值触发，不许模型自己觉得「这很特殊」
          function maybeSpecialMission() {
            const p = appState.player;
            if (!appState.special || typeof appState.special !== 'object') appState.special = {};
            const sp = appState.special;
            const cl = Array.isArray(p.cleared) ? p.cleared.length : 0;
            const coins = coinsNum(p.coins);
            const round = Number(p.round || 0);
            const subs = Array.isArray(p.subs) ? p.subs : [];

            // A｜每通关三个世界，管理局会亲自塞一单
            if (cl > 0 && cl % 3 === 0 && sp.cleared !== cl) {
              sp.cleared = cl;
              addPending('[官方特派]\n[来源]: 管理局直派（不是论坛，不是民间）\n[稀有度]: 三的倍数才会出现\n[内容]: 001 难得正经一次，转达一份没有走常规流程的正式指令，指定一个新世界并要求以非任务者身份进入。奖励高于常规，但失败会有实质惩罚。\n[要演]: 在下一轮开头把这份指令交到玩家手上，001 的语气要跟平时不一样。', '特派');
              showToast('📡 管理局发来一条直派指令');
              return true;
            }

            // B｜星币低于 200 且手上一条活都没有，穷到管理局看不下去
            if (coins < 200 && !subs.length && round - Number(sp.brokeAt || -99) >= 12) {
              sp.brokeAt = round;
              addPending('[官方特派]\n[来源]: 管理局救济单\n[触发]: 星币低于 200 且手上没有任何支线\n[内容]: 一份低风险、报酬刚好够回血的杂活，001 会一边嫌弃一边丢过来。\n[要演]: 直接给玩家，别再拖。', '特派');
              showToast('📡 穷成这样，管理局丢了份救济单');
              return true;
            }
            return false;
          }

          function claimCommission(idx) {
            const p = appState.player;
            const item = p.subs[idx];
            if (!item) return;
            const st = String(item.status || '');
            if (/已完成/.test(st)) {
              showToast('⚠️ 这条支线已经领过奖了');
              return;
            }
            if (!/可交付/.test(st)) {
              showToast('⚠️ 这条还没到可交付状态，等剧情推进再说');
              return;
            }
            const m = String(item.reward || '').match(/(\d+)/);
            const gain = m ? Number(m[1]) : 0;
            p.coins = String(coinsNum(p.coins) + gain);
            item.status = '已完成';
            item.stale = false;
            uninjectQuestRisk(item.tag || '');
            addPending('[交付委托]\n[内容]: ' + item.desc);
            saveState();
            renderAllViews();
            flashCoins();
            showToast('💰 已结算：' + item.desc + ' ＋' + gain + ' 星币');
          }

          // ============================================================
          // 5. 通用 UI 工具与后台事实注入引擎
          // ============================================================
          function showToast(msg) {
            let toast = hostDoc.getElementById('st-wh-pixel-toast');
            if (!toast) {
              toast = hostDoc.createElement('div');
              toast.id = 'st-wh-pixel-toast';
              hostDoc.body.appendChild(toast);
            }
            const head = String(msg || '').trim().charAt(0);
            // 消息自带表情就把麦穗让出来，别让"报错""星币变动"也顶着同一根麦穗
            const hasEmoji = !!head && /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(head);
            toast.innerHTML = '<span class="st-wh-toast-icon">' + (hasEmoji ? '' : '🌾') + '</span> <span></span>';
            toast.querySelector('span:last-child').textContent = msg;
            toast.classList.add('show');
            if (toast._timer) clearTimeout(toast._timer);
            if (toast._kill) clearTimeout(toast._kill);
            toast._timer = setTimeout(function () {
              toast.classList.remove('show');
              // 收起动画走完就把节点从 DOM 里摘掉，页面上不留任何残骸
              toast._kill = setTimeout(function () {
                if (toast && toast.parentNode) toast.parentNode.removeChild(toast);
              }, 360);
            }, 2600);
          }

          function setSyncBusy(busy) {
            appState._busy = !!busy;
            const btn = hostDoc.getElementById('st-wh-btn-global-refresh');
            if (btn) {
              btn.classList.toggle('busy', !!busy);
              btn.textContent = busy ? '⏳' : '🔄';
            }
          }

          function fillChatInput(text, closeAfterFill) {
            if (!text) return false;
            let textarea = hostDoc.querySelector('#send_textarea')
              || document.querySelector('#send_textarea')
              || hostDoc.querySelector('textarea[placeholder]')
              || document.querySelector('textarea');
            if (textarea) {
              try {
                const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
                if (setter) setter.call(textarea, text); else textarea.value = text;
              } catch (e) { textarea.value = text; }
              textarea.dispatchEvent(new Event('input', { bubbles: true }));
              textarea.dispatchEvent(new Event('change', { bubbles: true }));
              if (closeAfterFill) closeModal();
              showToast('✨ 已填入输入框');
              setTimeout(function () {
                try { textarea.scrollIntoView({ behavior: 'smooth', block: 'center' }); textarea.focus(); } catch (e) {}
              }, 80);
              return true;
            } else {
              showToast('⚠️ 没找到输入框，已复制到剪贴板');
              try { navigator.clipboard.writeText(text); } catch (e) {}
              return false;
            }
          }

          // 结算二次确认：第一次点变成警示态，4 秒内再点一次才真的发
          function armSettle(btn, run) {
            if (!btn) { run(); return; }
            if (btn.dataset.armed === '1') {
              btn.dataset.armed = '';
              btn.classList.remove('armed');
              if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
              run();
              return;
            }
            btn.dataset.origHtml = btn.innerHTML;
            btn.dataset.armed = '1';
            btn.classList.add('armed');
            btn.innerHTML = '⚠️ 再点一次确认结算';
            setTimeout(function () {
              if (btn.dataset.armed === '1') {
                btn.dataset.armed = '';
                btn.classList.remove('armed');
                if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
              }
            }, 4000);
          }

          // 一键自动发送消息并触发AI回复（无需碰输入框）
          let _isInternalSending = false;
          function sendAndTriggerAI(text, closeAfterSend, opts) {
            if (!text) return;
            opts = opts || {};
            // 先只取不清：等确认这一条真的进了对话，再把面板变动划掉。发失败就原样留着。
            const backup = Array.isArray(appState.pending) ? appState.pending.slice() : [];
            const hasPending = backup.length > 0;
            // 面板变动不再拼进这条消息：它们走隐藏注入，不冒充玩家说话
            const finalMsg = text;
            let chatLenBefore = 0;
            try { const _c = getSTContext(); chatLenBefore = (_c && Array.isArray(_c.chat)) ? _c.chat.length : 0; } catch (e) {}
            const settlePending = function () {
              let now = chatLenBefore;
              try { const _c2 = getSTContext(); now = (_c2 && Array.isArray(_c2.chat)) ? _c2.chat.length : chatLenBefore; } catch (e) {}
              const advanced = now > chatLenBefore;
              if (hasPending) {
                if (advanced) {
                  appState.pending = [];
                  saveState();
                  renderAllViews();
                } else {
                  appState.pending = backup;
                  saveState();
                  renderAllViews();
                  showToast('⚠ 这条没发出去，面板变动已放回来');
                }
              }
              // 真的进了对话才认账：绑定标记、首穿标记都等这一步，别在点下去的一瞬间就写死
              if (advanced && typeof opts.onSent === 'function') {
                try { opts.onSent(); } catch (e) {}
              }
            };
            setTimeout(settlePending, 1800);

            if (closeAfterSend) closeModal();
            showToast('🚀 指令已发送，正在召唤系统与剧情…');

            _isInternalSending = true;

            // 优先尝试写入 #send_textarea 并模拟点击酒馆发送按钮 #send_but（最稳妥、完美兼容酒馆正则与流式生成）
            const textarea = hostDoc.querySelector('#send_textarea') || document.querySelector('#send_textarea');
            const sendBtn = hostDoc.querySelector('#send_but') || document.querySelector('#send_but');

            if (textarea && sendBtn) {
              try {
                // 只发面板这条指令，绝不把玩家打了一半的草稿一起带走；发完把草稿放回输入框
                const existing = textarea.value ? textarea.value : '';
                const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
                const setV = function (v) {
                  if (setter) setter.call(textarea, v); else textarea.value = v;
                  textarea.dispatchEvent(new Event('input', { bubbles: true }));
                };
                setV(finalMsg);
                textarea.dispatchEvent(new Event('change', { bubbles: true }));
                setTimeout(function () {
                  try {
                    sendBtn.click();
                  } catch (err) {}
                  if (existing && existing.trim()) {
                    // 只在酒馆真把输入框取走（变空）之后才放回草稿，免得草稿和面板指令一起被发出去
                    setTimeout(function () {
                      try {
                        if (textarea.value === '') setV(existing);
                      } catch (err) {}
                    }, 600);
                  }
                  _isInternalSending = false;
                }, 40);
                return;
              } catch (e) {}
            }

            // 备用方案：使用 TavernHelper.triggerSlash 或 SillyTavern.getContext().executeSlashCommands
            try {
              // 面板指令天生是多行的，斜杠命令会在第一个换行处断掉、只发出半条，
              // 所以这条路只留给单行文本；多行一律退到"贴进输入框"，由玩家按发送。
              const th = hostWin.TavernHelper || window.TavernHelper;
              const safeText = finalMsg.replace(/\|/g, '｜');
              const singleLine = safeText.indexOf('\n') === -1;
              if (singleLine && th && typeof th.triggerSlash === 'function') {
                th.triggerSlash('/send ' + safeText + ' | /trigger');
                _isInternalSending = false;
                return;
              }
              const ctx = getSTContext();
              if (singleLine && ctx && typeof ctx.executeSlashCommands === 'function') {
                ctx.executeSlashCommands('/send ' + safeText + ' | /trigger');
                _isInternalSending = false;
                return;
              }
            } catch (e) {}

            _isInternalSending = false;
            fillChatInput(finalMsg, closeAfterSend);
          }


          function installSilentHook() {
            const ensure = function () {
              try {
                if (appState.pending && appState.pending.length) injectPendingPrompt();
              } catch (e) {}
            };
            onDoc('mousedown', function (e) {
              const target = e.target && e.target.closest ? e.target.closest('#send_but') : null;
              if (target) ensure();
            }, true);
            onDoc('touchstart', function (e) {
              const target = e.target && e.target.closest ? e.target.closest('#send_but') : null;
              if (target) ensure();
            }, { capture: true, passive: true });
            onDoc('keydown', function (e) {
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                if (e.target && e.target.id === 'send_textarea') ensure();
              }
            }, true);
          }

          function esc(s) {
            return String(s === undefined || s === null ? '' : s)
              .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
          }

          // ============================================================
          // 6. 样式
          // ============================================================
          function injectStyles() {
            if (hostDoc.getElementById('st-wh-stardew-styles')) return;
            const style = hostDoc.createElement('style');
            style.id = 'st-wh-stardew-styles';
            style.textContent = `
              /* ===== 主题变量：紫（默认）／蓝／原版 ===== */
              /* 中性色（底、边、字、木牌）三套一致，只有强调色与极淡的背景色跟着换 */
              :root {
                --wh-accent-bg: #EAE1F3;
                --wh-accent-bg2: #D8CBE8;
                --wh-accent-deep: #8C7BA8;
                --wh-accent-lt: #C0AED6;
                --wh-blue: #8FA8CE;
                --wh-blue-deep: #46608A;
                --wh-border: #C4A78F;
                --wh-border-mute: #B49A93;
                --wh-brown-mid: #A28168;
                --wh-edge: #FFF8F0;
                --wh-edge-brown: #C9AE94;
                /* 不随主题变的暖色胶囊（气泡／徽章／槽底），色值按实际截图校准 */
                --wh-chip-bg: #E8D6C6;
                --wh-chip-bg-deep: #DCC9B8;
                --wh-chip-bd: #D8C2AE;
                --wh-chip-slot: #E4CFBD;
                --wh-chip-gold-bg: #E8D6C6;
                --wh-chip-gold-bd: #D8C2AE;
                --wh-chip-gold-hi: #FFE299;
                --wh-chip-gold-lo: #E5A952;
                --wh-chip-warn-bg: #FBEBC4;
                --wh-chip-warn-bd: #D6B36A;
                --wh-fill: #E6DCF0;
                --wh-fill-lt: #EFE8F6;
                --wh-gold: #A98BB8;
                --wh-gold-bg: #F0E8F6;
                --wh-gold-deep: #7E6090;
                --wh-gold-lt: #C9B8DE;
                --wh-green: #A8C69A;
                --wh-green-bg: #E4EEDD;
                --wh-green-dark: #5A7551;
                --wh-green-deep: #7FA173;
                --wh-green-ink: #3F5B38;
                --wh-ink: #4A382E;
                --wh-ink2: #3B2D25;
                --wh-paper: #FFFDF9;
                --wh-pink: #E5AEB8;
                --wh-pink-bg: #F5DDE1;
                --wh-pink-deep: #C48BA6;
                --wh-plum: #8E5B72;
                --wh-red: #C9737F;
                --wh-red-dark: #7E3D4A;
                --wh-red-deep: #A85765;
                --wh-red-ink: #5E2A33;
                --wh-shell: #FDF7F0;
                --wh-surface: #FBF3EA;
                --wh-surface-hi: #F7E9E3;
                --wh-surface-top: #EDE4EC;
                --wh-text: #5C4A3F;
                --wh-text-sub: #8A6B57;
                --wh-text2: #6F594B;
                --wh-tint: #F3EEF7;
                --wh-tint2: #EDE6F2;
                --wh-title-b: #6B5040;
                --wh-wood: #A98363;
              }
              html[data-wh-theme="blue"],
              #st-wh-modal-wrap[data-theme="blue"] {
                --wh-accent-bg: #E3EDF4;
                --wh-accent-bg2: #D6E2E9;
                --wh-accent-deep: #7E97A8;
                --wh-accent-lt: #A8BCC7;
                --wh-blue: #8FA8CE;
                --wh-blue-deep: #46608A;
                --wh-border: #C4A78F;
                --wh-border-mute: #B49A93;
                --wh-brown-mid: #A28168;
                --wh-edge: #FFF8F0;
                --wh-edge-brown: #C9AE94;
                --wh-fill: #E0EAF1;
                --wh-fill-lt: #EAF2F7;
                --wh-gold: #6E8FA6;
                --wh-gold-bg: #E7F0F6;
                --wh-gold-deep: #5F7E92;
                --wh-gold-lt: #9FBACB;
                --wh-green: #A8C69A;
                --wh-green-bg: #E4EEDD;
                --wh-green-dark: #5A7551;
                --wh-green-deep: #7FA173;
                --wh-green-ink: #3F5B38;
                --wh-ink: #4A382E;
                --wh-ink2: #3B2D25;
                --wh-paper: #FFFDF9;
                --wh-pink: #E5AEB8;
                --wh-pink-bg: #F5DDE1;
                --wh-pink-deep: #C48BA6;
                --wh-plum: #8E5B72;
                --wh-red: #C9737F;
                --wh-red-dark: #7E3D4A;
                --wh-red-deep: #A85765;
                --wh-red-ink: #5E2A33;
                --wh-shell: #FDF7F0;
                --wh-surface: #FBF3EA;
                --wh-surface-hi: #F2E7E8;
                --wh-surface-top: #E2EAF2;
                --wh-text: #5C4A3F;
                --wh-text-sub: #8A6B57;
                --wh-text2: #6F594B;
                --wh-tint: #EFF4F7;
                --wh-tint2: #E9F0F4;
                --wh-title-b: #6B5040;
                --wh-wood: #A98363;
              }
              html[data-wh-theme="classic"],
              #st-wh-modal-wrap[data-theme="classic"] {
                --wh-accent-bg: #FBEBC4;
                --wh-accent-bg2: #FFE5A3;
                --wh-accent-deep: #B25900;
                --wh-accent-lt: #E6C280;
                --wh-blue: #8FA8CE;
                --wh-blue-deep: #46608A;
                --wh-border: #C9AE85;
                --wh-border-mute: #B79B78;
                --wh-brown-mid: #8B5A2B;
                --wh-edge: #FFFDF3;
                --wh-edge-brown: #D8C3A4;
                --wh-fill: #F5E2B8;
                --wh-fill-lt: #F5E4C2;
                --wh-gold: #BFA05C;
                --wh-gold-bg: #F6E7C6;
                --wh-gold-deep: #8A7340;
                --wh-gold-lt: #E8C87A;
                --wh-green: #9DBE84;
                --wh-green-bg: #DFF0D5;
                --wh-green-dark: #5A7551;
                --wh-green-deep: #7FA173;
                --wh-green-ink: #3F5B38;
                --wh-ink: #3D1D06;
                --wh-ink2: #3A2410;
                --wh-paper: #FFFEF8;
                --wh-pink: #D49A9A;
                --wh-pink-bg: #F7DEDE;
                --wh-pink-deep: #B47070;
                --wh-plum: #8E5B72;
                --wh-red: #A33A2B;
                --wh-red-dark: #7E2A22;
                --wh-red-deep: #8E2424;
                --wh-red-ink: #5E1A14;
                --wh-shell: #FDF5E0;
                --wh-surface: #FFF8E7;
                --wh-surface-hi: #FDF5E0;
                --wh-surface-top: #FFF6E0;
                --wh-text: #4A2408;
                --wh-text-sub: #8C6239;
                --wh-text2: #5A3312;
                --wh-tint: #FFF3D1;
                --wh-tint2: #FBEBC4;
                --wh-title-b: #6E320C;
                --wh-wood: #A85424;
              }

              wh_panel, .wh-hidden-data { display: none !important; }

              .st-wh-name-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
              .st-wh-name-line #st-wh-home-name { font-size: 17px; font-weight: bold; color: var(--wh-ink); letter-spacing: .5px; }
              .st-wh-title-line { font-size: 11px; color: var(--wh-text2); margin-top: 5px; line-height: 1.5; }
              .st-wh-k { display: inline-block; font-size: 10.5px; color: var(--wh-text2); background: var(--wh-chip-bg); border: 1px solid var(--wh-chip-bd); border-radius: 9px; padding: 1px 8px; margin-right: 8px; letter-spacing: .3px; min-width: 30px; text-align: center; white-space: nowrap; box-shadow: inset 0 1px 0 var(--wh-edge); }
              .st-wh-cond-line { display: flex; align-items: center; margin-top: 6px; }
              .st-wh-cond-chip { display: inline-block; font-size: 11px; border: 1px solid var(--wh-chip-bd); border-radius: 9px; padding: 1px 9px; letter-spacing: .5px; }
              .st-wh-cond-chip.lv-ok { color: var(--wh-green-ink); background: var(--wh-green-bg); border-color: var(--wh-green); }
              .st-wh-cond-chip.lv-warn { color: var(--wh-text); background: var(--wh-chip-warn-bg); border-color: var(--wh-chip-warn-bd); }
              .st-wh-cond-chip.lv-bad { color: var(--wh-red-dark); background: var(--wh-pink-bg); border-color: var(--wh-pink); }
              .st-wh-title-count { font-size: 10px; color: var(--wh-text2); margin-left: 5px; letter-spacing: .5px; }
              .st-wh-npc-count { font-size: 11px; color: var(--wh-text2); margin: 0 0 8px 2px; letter-spacing: .5px; }
              /* 主世界：这一整页休眠。压暗、去色，一眼看得出「不是没数据，是不该有」。 */
              /* 主世界：雷达整块灰掉，点不动 */
              .st-wh-radar-off { opacity: .38; filter: grayscale(1); pointer-events: none; user-select: none; }
              .st-wh-dormant { background: var(--wh-chip-bg2, rgba(0,0,0,.05)); border: 1px dashed var(--wh-border); opacity: .92; }
              .st-wh-radar-state { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: 0 0 8px; padding: 6px 8px;
                border-radius: 6px; background: var(--wh-chip-bg); font-size: 11px; color: var(--wh-text2); }
              .st-wh-radar-state > span { flex: 1; min-width: 120px; }
              .st-wh-dormant .st-wh-hint { color: var(--wh-text2); }
              .st-wh-npc-card { display: flex; gap: 10px; align-items: flex-start; background: var(--wh-surface); border: 2px solid var(--wh-text2); border-radius: 5px; padding: 9px 11px; margin-bottom: 8px; box-shadow: inset 0 0 0 1px var(--wh-chip-bd); }
              .st-wh-npc-card.gone { background: var(--wh-surface); border-color: var(--wh-border); opacity: .78; }
              .st-wh-npc-ava { flex: 0 0 auto; width: 36px; height: 36px; border-radius: 4px; background: linear-gradient(180deg,var(--wh-chip-bg),var(--wh-brown-mid)); border: 2px solid var(--wh-ink); color: var(--wh-ink); font-weight: bold; font-size: 16px; display: flex; align-items: center; justify-content: center; padding: 0; cursor: pointer; overflow: hidden; font-family: inherit; }
              .st-wh-npc-ava img { width: 100%; height: 100%; object-fit: cover; display: block; }
              .st-wh-npc-main { flex: 1 1 auto; min-width: 0; }
              .st-wh-npc-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
              .st-wh-npc-name { font-size: 14px; font-weight: bold; color: var(--wh-ink); }
              .st-wh-npc-name.dead { text-decoration: line-through; opacity: .6; }
              .st-wh-npc-rel { font-size: 10px; border-radius: 8px; padding: 1px 7px; border: 1px solid var(--wh-chip-bd); background: var(--wh-chip-bg); color: var(--wh-text2); }
              .st-wh-npc-rel.rel-good { background: var(--wh-green-bg); border-color: var(--wh-green); color: var(--wh-green-ink); }
              .st-wh-npc-rel.rel-warn { background: var(--wh-chip-warn-bg); border-color: var(--wh-chip-warn-bd); color: var(--wh-text); }
              .st-wh-npc-rel.rel-bad { background: var(--wh-pink-bg); border-color: var(--wh-pink); color: var(--wh-red-dark); }
              .st-wh-npc-here { font-size: 10px; color: var(--wh-green-ink); }
              .st-wh-npc-gone { font-size: 10px; color: var(--wh-text2); }
              .st-wh-npc-role { font-size: 11px; color: var(--wh-text2); margin-top: 3px; line-height: 1.5; }
              .st-wh-npc-note { font-size: 12px; color: var(--wh-ink); margin-top: 4px; line-height: 1.6; }
              .st-wh-npc-loc { font-size: 11px; color: var(--wh-text2); line-height: 1.5; padding-left: 7px; }
              .st-wh-npc-note { font-size: 12px; color: var(--wh-ink); line-height: 1.6; margin-top: 2px; padding-left: 7px; border-left: 2px solid var(--wh-border); }
              .st-wh-npc-lock-tip { font-size: 11px; line-height: 1.6; color: var(--wh-red-dark); background: var(--wh-surface); border: 1px dashed var(--wh-pink); border-radius: 4px; padding: 7px 9px; margin-bottom: 9px; }
              .st-wh-npc-card.locked { background: var(--wh-surface); }
              /* ===== 人脉雷达 v0.5.4 新版：两层卡片 + 标签 + 好感 ===== */
              .st-wh-npc-card2 { background: var(--wh-surface); border: 2px solid var(--wh-text2); border-radius: 5px; margin-bottom: 8px; box-shadow: inset 0 0 0 1px var(--wh-chip-bd); overflow: hidden; }
              .st-wh-npc-card2.isfake { border-color: #c0392b; box-shadow: 0 0 0 2px rgba(192,57,43,.18), inset 0 0 0 1px rgba(192,57,43,.25); }
              .st-wh-npc-card2.islike { border-color: #b8860b; }
              .st-wh-npc-card2.isfake.islike { border-color: #c0392b; }
              .st-wh-npc-card2.gone { opacity: .76; }
              .st-wh-npc-card2 > summary { display: flex; gap: 10px; align-items: flex-start; padding: 9px 11px; cursor: pointer; list-style: none; }
              .st-wh-npc-card2 > summary::-webkit-details-marker { display: none; }
              .st-wh-npc-smain { flex: 1 1 auto; min-width: 0; }
              .st-wh-npc-badges { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
              .st-wh-tagbadge { font-size: 10px; line-height: 16px; padding: 0 5px; border-radius: 3px; border: 1px solid var(--wh-chip-bd); background: var(--wh-chip-gold-bg); color: var(--wh-text); letter-spacing: .5px; }
              .st-wh-tagbadge.fake { background: #c0392b; border-color: #c0392b; color: #fff; }
              .st-wh-tagbadge.like { background: #fdf0f4; border-color: #d98aa0; color: #a4455e; }
              .st-wh-tagbadge.orig { background: var(--wh-chip-bg); }
              .st-wh-tagbadge.ch { background: var(--wh-chip-bg); }
              .st-wh-tagbadge.side { background: var(--wh-chip-gold-bg); }
              .st-wh-npc-sub { font-size: 11.5px; color: var(--wh-text2); margin-top: 2px; }
              .st-wh-npc-pill { font-size: 10px; line-height: 16px; padding: 0 6px; border-radius: 999px; border: 1px dashed var(--wh-chip-bd); color: var(--wh-text2); }
              .st-wh-aff { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
              .st-wh-aff-bar { flex: 1 1 auto; height: 7px; border-radius: 4px; background: var(--wh-chip-bg); border: 1px solid var(--wh-chip-bd); overflow: hidden; }
              .st-wh-aff-bar i { display: block; height: 100%; border-radius: 3px; background: linear-gradient(90deg,#e8a0b4,#c9738f); }
              .st-wh-aff-num { font-size: 11px; color: var(--wh-text); min-width: 22px; text-align: right; }
              .st-wh-aff-tier { font-size: 10px; color: var(--wh-text2); }
              .st-wh-npc-more { flex: 0 0 auto; color: var(--wh-text2); font-size: 12px; transition: transform .18s; }
              .st-wh-npc-card2[open] .st-wh-npc-more { transform: rotate(180deg); }
              .st-wh-npc-body { padding: 0 11px 10px; border-top: 1px dashed var(--wh-chip-bd); }
              .st-wh-npc-body .st-wh-npc-axis { border-top: none; }

              /* 场域小地图 */
              .st-wh-zmap { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 8px; }
              .st-wh-zone { background: var(--wh-surface); border: 1px dashed var(--wh-brown-mid); border-radius: 6px; padding: 7px 8px 9px; }
              .st-wh-zone.has { border-style: solid; }
              .st-wh-zone-name { font-size: 11px; color: var(--wh-text); letter-spacing: 1px; margin-bottom: 6px; opacity: .85; }
              .st-wh-zone-dots { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; min-height: 34px; }
              .st-wh-zone-empty { color: var(--wh-text2); font-size: 12px; }
              .st-wh-zone-more { font-size: 11px; color: var(--wh-text2); background: var(--wh-chip-bg); border: 1px solid var(--wh-chip-bd); border-radius: 10px; padding: 0 6px; }
              .st-wh-zdot { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; background: none; border: none; padding: 0; cursor: pointer; }
              .st-wh-zdot > :first-child, .st-wh-zdot img { width: 30px; height: 30px; border-radius: 50%; border: 2px solid var(--wh-text2); background: var(--wh-chip-bg); display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--wh-ink); object-fit: cover; }
              .st-wh-zdot.isfake > :first-child { border-color: #c0392b; box-shadow: 0 0 0 2px rgba(192,57,43,.22); }
              .st-wh-zdot.islike > :first-child { border-color: #b8860b; }
              .st-wh-zdot.gone { opacity: .5; }
              .st-wh-zdot-name { font-size: 9px; color: var(--wh-text2); max-width: 44px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
              .st-wh-mini-btn.on { background: var(--wh-text2); color: #fff; border-color: var(--wh-text2); }

              /* 001 吐槽气泡：白纸上的一小块便签，尾巴指着名字，整体向右上让开下方的血条 */
              .st-wh-name-line { position: relative; }
              .st-wh-001-bubble {
                position: absolute; z-index: 30; display: none;
                width: max-content; max-width: 232px; min-width: 92px;
                background: #fdf8ec;
                border: 1.5px solid #b99a6b;
                border-radius: 13px;
                padding: 7px 11px 8px;
                font-size: 12.5px; line-height: 1.62; letter-spacing: .2px;
                color: #5a4632; text-align: left;
                box-shadow: 0 7px 18px rgba(90,70,50,.17), inset 0 1px 0 #fffdf6;
                white-space: normal; word-break: break-word;
              }
              /* 尾巴：两块三角形叠出描边效果，方向由 JS 决定 */
              .st-wh-001-bubble:before, .st-wh-001-bubble:after {
                content: ''; position: absolute; width: 0; height: 0; border-style: solid;
              }
              .st-wh-001-bubble.tail-left:before { left: 9px; bottom: -9px; border-width: 9px 8px 0 0; border-color: #b99a6b transparent transparent transparent; }
              .st-wh-001-bubble.tail-left:after  { left: 10.5px; bottom: -6.5px; border-width: 7px 6px 0 0; border-color: #fdf8ec transparent transparent transparent; }
              .st-wh-001-bubble.tail-right:before { right: 9px; bottom: -9px; border-width: 9px 0 0 8px; border-color: #b99a6b transparent transparent transparent; }
              .st-wh-001-bubble.tail-right:after  { right: 10.5px; bottom: -6.5px; border-width: 7px 0 0 6px; border-color: #fdf8ec transparent transparent transparent; }
              .st-wh-001-bubble.below:before { top: -9px; bottom: auto; border-width: 0 8px 9px 0; border-color: transparent transparent #b99a6b transparent; }
              .st-wh-001-bubble.below:after  { top: -6.5px; bottom: auto; border-width: 0 6px 7px 0; border-color: transparent transparent #fdf8ec transparent; }
              .st-wh-001-bubble.below.tail-right:before { border-width: 0 0 9px 8px; }
              .st-wh-001-bubble.below.tail-right:after  { border-width: 0 0 7px 6px; }
              .st-wh-001-bubble span { display: block; white-space: normal; word-break: break-word; }
              @keyframes wh-bubble-in { from { opacity: 0; transform: translateY(3px) scale(.97); } to { opacity: 1; transform: none; } }
              .st-wh-001-bubble.on { animation: wh-bubble-in .15s ease-out both; }


              .st-wh-world-val { flex: 1 1 auto; min-width: 0; word-break: break-word; color: var(--wh-text); }
              .st-wh-world-dot { margin: 0 6px; color: var(--wh-brown-mid); }
              .st-wh-world-state { color: var(--wh-text2); }
              .st-wh-line { display: flex; align-items: flex-start; font-size: 12px; line-height: 1.6; color: var(--wh-ink); margin-top: 6px; word-break: break-word; }
              .st-wh-line .st-wh-k { margin-top: 2px; flex: 0 0 auto; }
              .st-wh-desire-box { margin-top: 11px; background: var(--wh-surface); border: 1px solid var(--wh-brown-mid); border-left: 4px solid var(--wh-text2); border-radius: 4px; padding: 7px 10px 9px; }
              .st-wh-desire-tag { display: inline-block; font-size: 10px; color: var(--wh-text); background: var(--wh-chip-gold-bg); border: 1px solid var(--wh-chip-gold-bd); border-radius: 3px; padding: 0 6px; letter-spacing: 1px; }
              .st-wh-desire-text { margin-top: 6px; font-size: 13px; color: var(--wh-ink); line-height: 1.6; }
              /* 执念进度：只显示系统判到的那一档，没有按钮，点不了 */
              .st-wh-desire-pct { float: right; font-size: 10px; letter-spacing: .5px; border-radius: 9px; padding: 1px 8px;
                border: 1px solid var(--wh-chip-gold-bd); color: var(--wh-text2); background: var(--wh-chip-gold-bg); }
              .st-wh-desire-pct.done { color: #2F5D3A; border-color: #7FA88A; background: #E4F0E6; }
              .st-wh-desire-why { margin-top: 4px; font-size: 11px; line-height: 1.6; color: var(--wh-text2); }
              .st-wh-record-line { margin-top: 11px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

              .st-wh-npc-axis { margin: 5px 0 0; padding: 6px 0 0; border-top: 1px dashed var(--wh-chip-bd); }
              .st-wh-npc-arow { display: flex; gap: 6px; font-size: 12px; line-height: 1.6; color: var(--wh-ink); margin-bottom: 2px; }
              .st-wh-npc-arow b { flex: 0 0 26px; color: var(--wh-text-sub); font-weight: bold; }
              .st-wh-npc-arow:last-child b { color: var(--wh-text2); }
              .st-wh-npc-arow span { flex: 1 1 auto; min-width: 0; }
              .st-wh-npc-foot { margin-top: 7px; }
              .st-wh-npc-group { margin: 8px 0 4px; font-size: 11px; color: var(--wh-text2); letter-spacing: 1px; }
              .st-wh-npc-group::before { content: '· '; }

              /* 首页主线瘦条 */
              .st-wh-mainline-strip { display: flex; gap: 8px; align-items: stretch; width: 100%; text-align: left; border: 1px solid var(--wh-brown-mid); border-radius: 5px; background: var(--wh-surface); padding: 7px 9px; margin-bottom: 8px; cursor: pointer; font-family: inherit; box-shadow: inset 0 0 0 1px var(--wh-chip-bd); }
              .st-wh-mainline-strip:active { background: var(--wh-chip-bg); }
              .st-wh-ml-icon { font-size: 15px; line-height: 1.3; flex: 0 0 auto; }
              .st-wh-ml-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
              .st-wh-ml-title { font-size: 12px; font-weight: bold; color: var(--wh-ink2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
              .st-wh-ml-desc { font-size: 11px; color: var(--wh-text2); line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
              .st-wh-ml-side { flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; justify-content: center; gap: 2px; }
              .st-wh-ml-reward { font-size: 11px; color: var(--wh-text2); font-weight: bold; white-space: nowrap; }
              .st-wh-ml-go { font-size: 13px; color: var(--wh-brown-mid); line-height: 1; }
              /* 世界概述卡头 */
              .st-wh-lore-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 10px; letter-spacing: 1px; color: var(--wh-text-sub); margin-bottom: 4px; }
              /* 通用头像选择浮层 */
              .st-wh-av-layer { position: fixed; inset: 0; z-index: 2147483640; background: rgba(35,18,4,.5); display: flex; align-items: center; justify-content: center; padding: 16px; }
              .st-wh-av-pop { width: 100%; max-width: 330px; background: var(--wh-surface); border: 2px solid var(--wh-text); border-radius: 6px; padding: 11px; box-shadow: 0 8px 26px rgba(0,0,0,.35); }
              .st-wh-av-title { font-size: 12px; color: var(--wh-ink); font-weight: bold; margin-bottom: 8px; }
              .st-wh-av-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 8px; }
              .st-wh-av-emoji { width: 100%; height: 40px; display: flex; align-items: center; justify-content: center; font-size: 20px; background: var(--wh-surface); border: 1px solid var(--wh-chip-bd); border-radius: 4px; cursor: pointer; padding: 0; font-family: inherit; }
              .st-wh-av-emoji:active { background: var(--wh-chip-bg); }
              .st-wh-av-emoji.on { outline: 2px solid var(--wh-border); background: var(--wh-chip-bg); }
              .st-wh-av-sub { margin: 4px 0 6px; font-size: 12px; color: var(--wh-text2); letter-spacing: 1px; }
              /* 头像框：盖在头像上的一层，不吃点击；同一时刻只挂一个，所以永远不会叠加 */
              .st-wh-npc-ava, .st-wh-sys-avatar, .st-wh-avatar-box { position: relative; }
              .st-wh-frame { position: absolute; inset: 0; pointer-events: none; z-index: 3; border-radius: inherit; }
              .st-wh-frame img { width: 100%; height: 100%; object-fit: fill; display: block; border-radius: inherit; }
              .st-wh-frame.f-rank1 { border: 2px solid #b8860b; box-shadow: inset 0 0 6px rgba(184,134,11,.5), 0 0 5px rgba(184,134,11,.4); }
              .st-wh-frame.f-rank2 { border: 2px solid #9aa5b1; box-shadow: inset 0 0 4px rgba(154,165,177,.45); }
              .st-wh-npc-edit { flex: 0 0 auto; width: 22px; height: 22px; line-height: 20px; text-align: center; border-radius: 4px; border: 1px solid var(--wh-chip-bd); background: var(--wh-chip-bg); color: var(--wh-text2); font-size: 12px; cursor: pointer; padding: 0; }
              .st-wh-npc-edit:active { background: var(--wh-chip-gold-bg); }
              .st-wh-npcedit-ov { position: fixed; inset: 0; z-index: 2147483641; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center; padding: 16px; }
              .st-wh-npcedit { width: 100%; max-width: 420px; max-height: 84vh; overflow: auto; background: var(--wh-surface, #fff); border: 2px solid var(--wh-text2, #8a7a66); border-radius: 8px; box-shadow: 0 12px 40px rgba(0,0,0,.35); }
              .st-wh-npcedit-hd { padding: 10px 12px; font-weight: bold; border-bottom: 1px solid var(--wh-chip-bd, #d8cbb8); }
              .st-wh-npcedit-bd { padding: 8px 12px; }
              .st-wh-npcedit-row { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
              .st-wh-npcedit-row b { flex: 0 0 42px; font-size: 12px; font-weight: normal; color: var(--wh-text2, #8a7a66); }
              .st-wh-npcedit-row input { flex: 1; min-width: 0; padding: 6px 8px; font-size: 13px; border: 1px solid var(--wh-chip-bd, #d8cbb8); border-radius: 4px; background: var(--wh-bg, #faf6ef); color: var(--wh-ink, #3b3229); }
              .st-wh-npcedit-ft { display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--wh-chip-bd, #d8cbb8); }
              .st-wh-npcedit-ft button { padding: 6px 12px; font-size: 13px; border-radius: 4px; border: 1px solid var(--wh-chip-bd, #d8cbb8); background: var(--wh-chip-bg, #f2ead9); cursor: pointer; }
              .st-wh-npcedit-del { color: #a33; border-color: #d8a9a9 !important; }
              .st-wh-npcedit-save { background: var(--wh-chip-gold-bg, #efe0c0) !important; font-weight: bold; }
              .st-wh-npc-card2.locked { border-style: dashed; opacity: .72; display: flex; align-items: center; gap: 10px; padding: 10px; }
              .st-wh-npc-card2.locked .st-wh-npc-name { color: var(--wh-text2); letter-spacing: 2px; }
              .st-wh-av-row { display: flex; gap: 6px; margin-top: 6px; }
              .st-wh-av-row .st-wh-input { flex: 1 1 auto; min-width: 0; }
              #st-wh-pixel-toast {
                position: fixed; top: 24px; left: 50%; transform: translate(-50%, -160%);
                opacity: 0; visibility: hidden;
                z-index: 2147483670;
                background: linear-gradient(180deg, var(--wh-chip-bg) 0%, var(--wh-border-mute) 100%);
                border: 3px solid var(--wh-ink);
                box-shadow: inset 0 0 0 2px var(--wh-text2), 0 6px 0 var(--wh-ink2), 0 8px 16px rgba(0,0,0,.45);
                color: var(--wh-ink2); font-family: 'Courier New','Microsoft YaHei',monospace;
                font-size: 14px; font-weight: bold; padding: 10px 20px; border-radius: 6px;
                display: flex; align-items: center; gap: 8px;
                transition: transform .3s cubic-bezier(.34,1.56,.64,1), opacity .22s ease;
                pointer-events: none;
                max-width: 86vw; box-sizing: border-box;
              }
              #st-wh-pixel-toast span:last-child { white-space: normal; text-align: left; line-height: 1.45; }
              .st-wh-toast-icon { flex: 0 0 auto; font-size: 15px; line-height: 1; }
              .st-wh-empty {
                text-align: center; padding: 22px 12px; color: var(--wh-text-sub);
                font-size: 12px; line-height: 1.7; opacity: .85;
              }
              .st-wh-pd-cmts {
                margin-top: 6px; padding: 6px 2px 2px 8px;
                border-left: 2px solid var(--wh-border-mute);
                font-size: 11.5px; line-height: 1.6; color: var(--wh-text2);
              }
              .st-wh-pd-cmts > div + div { margin-top: 4px; }
              #st-wh-pixel-toast.show { top: 24px; transform: translate(-50%, 0); opacity: 1; visibility: visible; }

              #st-wh-float-ball {
                position: fixed; z-index: 2147483600; width: 40px; height: 40px;
                background: radial-gradient(circle at 32% 28%, var(--wh-chip-bg) 0%, var(--wh-chip-bg) 52%, var(--wh-brown-mid) 100%);
                border: 2px solid var(--wh-ink);
                box-shadow: inset 0 1px 0 rgba(255,255,255,.85), 0 2px 0 var(--wh-ink2), 0 4px 10px rgba(0,0,0,.32);
                border-radius: 50%; display: flex; align-items: center; justify-content: center;
                cursor: grab; user-select: none; touch-action: none;
                font-family: 'Courier New','Microsoft YaHei',monospace;
                opacity: .42;
                transform: translateX(var(--wh-hide-x, 0px));
                transition: opacity .22s ease, transform .22s ease;
              }
              #st-wh-float-ball:hover,
              #st-wh-float-ball.dragging,
              #st-wh-float-ball.panel-open {
                opacity: 1;
                transform: translateX(0) scale(1.05);
              }
              #st-wh-float-ball:active { cursor: grabbing; transform: translateX(0) scale(.95); }
              #st-wh-float-ball .ball-icon { font-size: 17px; line-height: 1; pointer-events: none; }
              #st-wh-float-ball .ball-label { display: none; }

              /* 【层级表】新加浮层一律照这个排，不要再各自写死一个数：
                 3600 悬浮球 · 3610 面板本体 · 3640 头像/头像框选择层 ·
                 3641 人物编辑层 · 3670 顶部提示。盖不住或者反过来压住面板，就是没照这张表。 */
              #st-wh-modal-wrap {
                position: fixed; top: 50%; left: 50%; transform: translate(-50%,-50%);
                z-index: 2147483610; width: 840px; max-width: 95vw; height: 620px; max-height: 89vh;
                background: var(--wh-shell); border: 3px solid var(--wh-text-sub);
                box-shadow: inset 0 0 0 1px var(--wh-border), inset 0 2px 0 rgba(255,230,190,.35), 0 5px 16px rgba(60,25,0,.34);
                border-radius: 8px; display: none; flex-direction: column;
                font-family: 'Courier New','Microsoft YaHei',monospace; color: var(--wh-ink);
                user-select: none; overflow: hidden;
              }
              #st-wh-modal-wrap.open { display: flex; }

              .st-wh-titlebar { background: linear-gradient(180deg,var(--wh-wood) 0%,var(--wh-title-b) 100%); border-bottom: 3px solid var(--wh-title-b); box-shadow: inset 0 1px 0 var(--wh-edge-brown), 0 2px 0 rgba(90,70,58,.18); padding: 12px 13px; display: flex; align-items: center; gap: 8px; cursor: move; touch-action: none; color: var(--wh-edge); }
              .st-wh-title-left { flex: 1; min-width: 0; display: flex; align-items: center; font-size: 16.5px; font-weight: bold; letter-spacing: .8px; text-shadow: 1px 1px 0 var(--wh-ink2); white-space: nowrap; overflow: hidden; }
              .st-wh-title-right { flex-shrink: 0; display: flex; align-items: center; gap: 6px; }
              .st-wh-burger-btn { flex-shrink: 0; width: 32px; height: 32px; background: transparent !important;
                border: 2px solid var(--wh-ink) !important; border-radius: 5px; }
              .st-wh-burger { display: flex; flex-direction: column; justify-content: center; gap: 3.5px; width: 15px; height: 15px; }
              .st-wh-burger i { display: block; height: 2.4px; border-radius: 1.4px; background: var(--wh-edge); }
              .st-wh-coin-pill { background: linear-gradient(180deg,var(--wh-edge),var(--wh-chip-bg)); border: 2px solid var(--wh-ink); border-radius: 6px; color: var(--wh-text2); text-shadow: none; padding: 3px 10px 3px 8px; font-size: 13px; font-weight: bold; white-space: nowrap; }
              .st-wh-icon-btn { background: linear-gradient(180deg,var(--wh-edge),var(--wh-chip-bg)); border: 2px solid var(--wh-ink); color: var(--wh-text2); width: 26px; height: 26px; border-radius: 4px; cursor: pointer; flex-shrink: 0; font-weight: bold; font-size: 13px; display: flex; align-items: center; justify-content: center; }
              .st-wh-icon-btn:hover { background: var(--wh-chip-bg-deep); }
              .st-wh-icon-btn.busy { animation: st-wh-spin 1s linear infinite; }
              @keyframes st-wh-spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }
              .st-wh-close-btn { background: var(--wh-red); border: 2px solid var(--wh-ink); box-shadow: inset 0 2px 0 var(--wh-pink-bg); color: #FFF; width: 26px; height: 26px; border-radius: 4px; font-weight: bold; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
              .st-wh-close-btn:hover { background: var(--wh-pink); }

              .st-wh-body { display: flex; flex: 1; overflow: hidden; background: var(--wh-shell); margin: 4px; border: 1px solid var(--wh-chip-bd); box-shadow: inset 0 1px 0 #FFFFFF, inset 0 0 14px rgba(150,120,110,.05); border-radius: 4px; }

              .st-wh-main-col { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
              .st-wh-content { background: linear-gradient(180deg,var(--wh-surface-top) 0%,var(--wh-surface-hi) 55%,var(--wh-surface) 100%); flex: 1; padding: 9px 14px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
              .st-wh-pane { display: none; flex-direction: column; gap: 12px; }
              .st-wh-pane.active { display: flex; }

              .st-wh-page-header { display: flex; justify-content: space-between; align-items: center; padding: 0 0 7px; gap: 8px;
                border-bottom: 2px dotted var(--wh-chip-bd); }
              .st-wh-page-title { font-size: 17px; font-weight: bold; color: var(--wh-ink); position: relative; padding-left: 11px; letter-spacing: .3px; }
              .st-wh-page-title::before { content: ''; position: absolute; left: 0; top: 50%; transform: translateY(-50%);
                width: 4px; height: 15px; border-radius: 2px;
                background: linear-gradient(180deg,var(--wh-border),var(--wh-text2)); box-shadow: inset 0 1px 0 var(--wh-chip-bd); }

              .st-wh-back-btn {
                background: var(--wh-brown-mid); border: 2px solid var(--wh-ink); color: var(--wh-ink2);
                padding: 4px 10px; font-size: 12px; font-weight: bold; border-radius: 4px; cursor: pointer; white-space: nowrap;
              }
              .st-wh-back-btn:hover { background: var(--wh-chip-bg); }

              .st-wh-profile-card {
                background: linear-gradient(180deg,var(--wh-surface),var(--wh-surface)); border: 2px solid var(--wh-text);
                box-shadow: inset 0 1px 0 var(--wh-edge), inset 0 0 0 2px var(--wh-border), 0 2px 4px rgba(90,58,22,.1);
                padding: 12px; border-radius: 4px; display: flex; flex-direction: column; gap: 8px;
              }
              .st-wh-profile-top { display: flex; align-items: center; gap: 10px; }
              .st-wh-rank {
                display: inline-block; min-width: 14px; text-align: center; font-weight: bold; font-size: 11px;
                padding: 0 4px; border: 1px solid var(--wh-ink); border-radius: 3px; color: var(--wh-ink2); background: var(--wh-border);
                line-height: 1.5;
              }
              .st-wh-rank.r-S { background: var(--wh-border); border-color: var(--wh-text); }
              .st-wh-rank.r-A { background: var(--wh-tint2); border-color: var(--wh-blue-deep); }
              .st-wh-rank.r-B { background: var(--wh-green-bg); border-color: var(--wh-green-ink); }
              .st-wh-rank.r-C { background: var(--wh-chip-bg); border-color: var(--wh-text2); }
              .st-wh-cleared-note { color: var(--wh-text); font-size: 12px; margin-top: 2px; line-height: 1.5; font-weight: normal; }
              .st-wh-avatar-box {
                width: 42px; height: 42px; background: var(--wh-border); border: 2px solid var(--wh-ink); border-radius: 5px;
                display: flex; align-items: center; justify-content: center; font-size: 20px; flex-shrink: 0;
                box-shadow: inset 0 1px 3px rgba(0,0,0,.2); cursor: pointer; overflow: hidden;
              }
              .st-wh-avatar-box:hover { filter: brightness(1.06); }
              /* 万人迷光环：方形金环贴着像素风的边，四角各一点星芒在闪 */
              .st-wh-avatar-box.is-halo { overflow: visible; border-color: #d9a441; }
              .st-wh-avatar-box.is-halo img { border-radius: 3px; }
              .st-wh-avatar-box.is-halo::before {
                content: ''; position: absolute; inset: -4px; border-radius: 7px; padding: 2px; box-sizing: border-box;
                background: conic-gradient(from 0deg,#f6c76a,#fff6cd,#d99a2b,#fff2bf,#f6c76a);
                -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
                -webkit-mask-composite: xor; mask-composite: exclude;
                animation: wh-halo-flow 4.2s ease-in-out infinite;
                filter: drop-shadow(0 0 5px rgba(240,196,110,.85));
                pointer-events: none;
              }
              .st-wh-avatar-box.is-halo::after {
                content: ''; position: absolute; inset: -9px; border-radius: 10px; pointer-events: none;
                background:
                  radial-gradient(circle at 50% 0%, #fff9df 0 1.8px, rgba(255,236,170,0) 3px),
                  radial-gradient(circle at 100% 50%, #fff9df 0 1.5px, rgba(255,236,170,0) 2.6px),
                  radial-gradient(circle at 50% 100%, #fff9df 0 1.8px, rgba(255,236,170,0) 3px),
                  radial-gradient(circle at 0% 50%, #fff9df 0 1.5px, rgba(255,236,170,0) 2.6px);
                animation: wh-halo-twinkle 2.6s ease-in-out infinite;
              }
              @keyframes wh-halo-flow {
                0%, 100% { filter: drop-shadow(0 0 5px rgba(240,196,110,.85)) brightness(1); }
                50% { filter: drop-shadow(0 0 9px rgba(255,214,140,1)) brightness(1.2); }
              }
              @keyframes wh-halo-twinkle {
                0%, 100% { opacity: .45; transform: scale(.96); }
                50% { opacity: 1; transform: scale(1.04); }
              }
              .st-wh-avatar-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
              .st-wh-avatar-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
              .st-wh-mode-tag{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;font-size:11px;line-height:1.7;background:var(--wh-chip-bg);color:var(--wh-text);border:1px solid var(--wh-chip-bd);vertical-align:middle;font-weight:400;letter-spacing:0;}
              .st-wh-profile-name{ font-size: 15px; font-weight: bold; color: var(--wh-ink2); overflow-wrap: anywhere; }
              .st-wh-avatar-picker {
                background: var(--wh-chip-bg); border: 2px solid var(--wh-text); border-radius: 4px;
                padding: 8px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
              }
              .st-wh-avatar-picker .emoji-btn {
                width: 34px; height: 34px; font-size: 18px; line-height: 1;
                background: var(--wh-surface); border: 2px solid var(--wh-text); border-radius: 4px; cursor: pointer;
              }
              .st-wh-avatar-picker .emoji-btn:hover { background: var(--wh-chip-bg); }
              .st-wh-profile-info { flex: 1; font-size: 13px; line-height: 1.7; }
              .st-wh-ico { font-weight: 400; color: var(--wh-ink); }

              /* v0.3.0 九宫格导航 */
              .st-wh-navmask { position: absolute; inset: 0; background: rgba(40,20,5,.42); display: none; z-index: 30; }
              .st-wh-navmask.open { display: block; }
              .st-wh-navgrid { position: absolute; left: 8px; right: 8px; top: 54px; display: none;
                grid-template-columns: repeat(3,1fr); gap: 7px; padding: 9px; background: var(--wh-surface);
                border: 3px solid var(--wh-ink); border-radius: 6px; box-shadow: 0 8px 20px rgba(40,20,5,.42); z-index: 31; }
              .st-wh-navgrid.open { display: grid; }
              .st-wh-navcell { background: linear-gradient(180deg,var(--wh-edge),var(--wh-fill)); box-shadow: inset 0 1px 0 var(--wh-edge), 0 2px 0 var(--wh-border); border: 2px solid var(--wh-text2);
                border-radius: 5px; padding: 10px 3px; font-size: 12px; font-weight: 700; color: var(--wh-ink);
                cursor: pointer; font-family: inherit; text-align: center; }
              .st-wh-navcell.on { background: linear-gradient(180deg,var(--wh-fill),var(--wh-brown-mid)); border-color: var(--wh-ink); color: var(--wh-ink); }
              .st-wh-navcell .ci { display: block; font-size: 12px; color: var(--wh-text2); margin-bottom: 3px; font-weight: 400; }
              .st-wh-navcell.on .ci { color: var(--wh-text); }

              /* v0.3.0 局内论坛 */
              .st-wh-forum-tools { display: flex; gap: 6px; margin-bottom: 9px; flex-wrap: wrap; }
              .st-wh-forum-tools .st-wh-mini-btn, .st-wh-forum-post .st-wh-mini-btn {
                background: linear-gradient(180deg,var(--wh-edge),var(--wh-chip-bg)); border: 2px solid var(--wh-text2); color: var(--wh-ink); }
              .st-wh-forum-post { background: linear-gradient(180deg,var(--wh-surface),var(--wh-surface)); border: 2px solid var(--wh-text2); border-radius: 5px;
                padding: 9px 10px; margin-bottom: 8px; box-shadow: inset 0 1px 0 var(--wh-edge), inset 0 0 0 1px var(--wh-chip-bd), 0 2px 3px rgba(90,58,22,.08); }
              .st-wh-fp-head { display: flex; align-items: center; gap: 6px; font-size: 10.5px; color: var(--wh-text-sub); }
              .st-wh-fp-tag { background: var(--wh-chip-bg); border: 1px solid var(--wh-chip-bd); border-radius: 7px; padding: 0 6px; color: var(--wh-text2); }
              .st-wh-fp-title { font-size: 13px; font-weight: bold; color: var(--wh-ink); margin: 4px 0 3px; }
              .st-wh-fp-body { font-size: 12px; color: var(--wh-ink); line-height: 1.55; white-space: pre-wrap; }
              .st-wh-fp-foot { display: flex; align-items: center; gap: 10px; margin-top: 6px; font-size: 11px; color: var(--wh-text-sub); }
              .st-wh-fp-reply { font-size: 11.5px; color: var(--wh-text); background: var(--wh-surface); border-left: 2px solid var(--wh-chip-bd);
                padding: 3px 7px; margin-top: 4px; border-radius: 0 3px 3px 0; line-height: 1.5; }
              .st-wh-fp-input { display: flex; gap: 5px; margin-top: 6px; }
              .st-wh-fp-input input { flex: 1; min-width: 0; font-size: 11.5px; padding: 4px 7px; font-family: inherit;
                border: 1px solid var(--wh-border); border-radius: 4px; background: var(--wh-edge); color: var(--wh-ink); }

              /* v0.4.0 面板内「此刻可做」 */
              .st-wh-choice-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
              .st-wh-choice-btn { display: flex; align-items: flex-start; gap: 7px; width: 100%; box-sizing: border-box;
                background: var(--wh-surface); border: 2px solid var(--wh-text2); border-radius: 5px; padding: 7px 10px;
                font-size: 12px; color: var(--wh-ink); text-align: left; cursor: pointer;
                box-shadow: 0 2px 0 var(--wh-border); font-family: inherit; line-height: 1.45; }
              .st-wh-choice-btn:active { transform: translateY(1px); box-shadow: 0 1px 0 var(--wh-border); }
              .st-wh-choice-btn .ca { font-weight: bold; color: var(--wh-text); flex: 0 0 auto; }
              .st-wh-choice-btn .cd { color: var(--wh-text2); }
              .st-wh-choice-strip.empty { opacity: .6; cursor: default; }
              .st-wh-choice-strip .st-wh-ml-go { display: inline-block; transition: transform .15s; }

              .st-wh-vit { margin: 8px 0 6px; }
              .st-wh-vit-row { display: flex; align-items: center; gap: 5px; margin-bottom: 6px; }
              .st-wh-vit-label { width: 54px; flex-shrink: 0; font-size: 12px; color: var(--wh-ink); white-space: nowrap; }
              .st-wh-ico { display: inline-block; width: 13px; text-align: center; font-size: 12px; line-height: 1; }
              .st-wh-ico.hp { font-size: 11px; }
              .st-wh-ico.sp { font-size: 12.5px; }
              .st-wh-vit-bar { position: relative; flex: 1; min-width: 0; height: 16px; background: var(--wh-chip-slot); border: 1px solid var(--wh-text2); border-radius: 8px; overflow: hidden; }
              .st-wh-vit-bar i { display: block; height: 100%; width: 100%; transition: width .25s; background: linear-gradient(90deg, var(--wh-red-deep), var(--wh-pink)); }
              .st-wh-vit-bar i.sp { background: linear-gradient(90deg, var(--wh-blue-deep), var(--wh-blue)); }
              .st-wh-vit-bar i.low { background: linear-gradient(90deg, var(--wh-red-ink), var(--wh-red-deep)); }
              .st-wh-main-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
              .st-wh-main-num { flex-shrink: 0; font-size: 12px; font-weight: bold; color: var(--wh-text); }
              .st-wh-main-bar { position: relative; height: 12px; margin-top: 6px; background: var(--wh-chip-slot); border: 1px solid var(--wh-text2); border-radius: 6px; overflow: hidden; }
              .st-wh-main-bar i { display: block; height: 100%; width: 0%; transition: width .3s; background: linear-gradient(90deg, var(--wh-wood), var(--wh-accent-bg2)); }
              .st-wh-vit-num { position: absolute; right: 7px; top: 50%; transform: translateY(-50%); font-size: 10px; font-weight: bold; color: var(--wh-surface); letter-spacing: .2px; white-space: nowrap; font-variant-numeric: tabular-nums; pointer-events: none; text-shadow: -1px 0 0 rgba(58,26,4,.95), 1px 0 0 rgba(58,26,4,.95), 0 -1px 0 rgba(58,26,4,.95), 0 1px 0 rgba(58,26,4,.95), 0 2px 2px rgba(40,18,0,.5); }
              .st-wh-vit-cond { font-size: 12px; color: var(--wh-ink); }
              .st-wh-vit-bar i.hit { animation: whHit .5s ease; }
              @keyframes whHit { 0% { filter: brightness(1.9); } 100% { filter: none; } }

              .st-wh-pending { display: flex; align-items: center; gap: 8px; margin: 6px 14px 0; padding: 6px 10px;
                background: var(--wh-surface); border: 2px solid var(--wh-text-sub); border-left-width: 6px; border-radius: 4px; font-size: 12px; color: var(--wh-ink); }
              .st-wh-pending span { flex: 1; }
              .st-wh-pending button { background: var(--wh-text); color: var(--wh-surface); border: none; border-radius: 3px; padding: 4px 10px; font-size: 11px; cursor: pointer; font-weight: bold; }
              .st-wh-pending button:hover { filter: brightness(1.1); }
              .st-wh-sync-bad { border-left-color: #B4564B; background: #F7E9E6; color: #7A2E24; cursor: pointer; }
              .st-wh-sync-bad span { font-weight: bold; }

              .st-wh-item-btn .buy-hint { color: var(--wh-text2); font-size: 11px; }
              .st-wh-quest-card.diff-easy { border-left: 6px solid var(--wh-green-dark); }
              .st-wh-quest-card.diff-mid { border-left: 6px solid var(--wh-text2); }
              .st-wh-quest-card.diff-hard { border-left: 6px solid var(--wh-red-deep); }
              #st-wh-top-coins.flash { animation: whCoin .6s ease; }
              @keyframes whCoin { 0% { transform: scale(1.18); color: var(--wh-border); } 100% { transform: scale(1); } }
              .st-wh-badge { display: inline-block; background: var(--wh-text); color: var(--wh-surface); padding: 1px 8px; border-radius: 3px; font-size: 11px; margin-left: 6px; }

              /* 通关纪念册抽屉 */
              .st-wh-album-toggle {
                background: var(--wh-chip-bg); border: 2px solid var(--wh-text); color: var(--wh-ink);
                padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: bold;
                cursor: pointer; vertical-align: middle;
              }
              .st-wh-album-toggle:hover { background: var(--wh-chip-bg); }
              .st-wh-album-box {
                background: var(--wh-chip-bg); border: 2px solid var(--wh-text); border-radius: 6px;
                padding: 10px; margin-top: 6px; display: none; flex-direction: column; gap: 8px;
              }
              .st-wh-album-box.open { display: flex; }
              .st-wh-album-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 8px; }
              .st-wh-album-card {
                background: var(--wh-surface); border: 2px solid var(--wh-text); border-radius: 5px; padding: 9px 11px;
                box-shadow: inset 0 0 0 1px var(--wh-border), 0 2px 0 var(--wh-ink); display: flex; flex-direction: column; gap: 5px;
              }
              .st-wh-album-head { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-weight: bold; font-size: 13px; color: var(--wh-ink2); }
              .st-wh-album-title-pill {
                align-self: flex-start; background: linear-gradient(180deg,var(--wh-chip-gold-hi),var(--wh-chip-gold-lo));
                border: 1px solid var(--wh-text); color: var(--wh-ink2); padding: 1px 8px; border-radius: 999px;
                font-size: 11px; font-weight: bold;
              }

              /* ---- 印章纪念册 ---- */
              .st-wh-seal-count { font-size: 11.5px; color: var(--wh-text2); margin-bottom: 7px; letter-spacing: .5px; }
              .st-wh-seal-grid { display: grid; grid-template-columns: 1fr; gap: 9px; }
              .st-wh-seal-card {
                display: flex; gap: 10px; align-items: center;
                background: linear-gradient(180deg,var(--wh-edge),var(--wh-chip-bg)); border: 2px solid var(--wh-text); border-radius: 6px;
                padding: 10px 11px; box-shadow: inset 0 0 0 1px var(--wh-border), 0 2px 0 var(--wh-ink);
              }
              .st-wh-seal {
                flex: 0 0 auto; width: 52px; height: 52px; border-radius: 50%; border: 2.5px solid var(--wh-red-deep);
                display: flex; flex-direction: column; align-items: center; justify-content: center;
                transform: rotate(-7deg); background: radial-gradient(circle at 35% 30%, var(--wh-surface), var(--wh-chip-bg));
                box-shadow: inset 0 0 0 3px var(--wh-surface), 0 1px 2px rgba(74,37,17,.25);
              }
              .st-wh-seal span { font-size: 23px; font-weight: bold; line-height: 1; color: var(--wh-red-deep); font-family: Georgia, serif; }
              .st-wh-seal i { font-size: 8px; font-style: normal; color: var(--wh-red); letter-spacing: 1px; margin-top: 1px; }
              .st-wh-seal.r-S { border-color: var(--wh-gold); } .st-wh-seal.r-S span { color: var(--wh-gold); } .st-wh-seal.r-S i { color: var(--wh-gold-lt); }
              .st-wh-seal.r-B { border-color: var(--wh-gold-deep); } .st-wh-seal.r-B span { color: var(--wh-gold-deep); } .st-wh-seal.r-B i { color: var(--wh-gold); }
              .st-wh-seal.r-C { border-color: var(--wh-text2); } .st-wh-seal.r-C span { color: var(--wh-text); } .st-wh-seal.r-C i { color: var(--wh-text-sub); }
              .st-wh-seal.r-none { border-style: dashed; border-color: var(--wh-border); background: none; box-shadow: none; opacity: .75; }
              .st-wh-seal.r-none span { color: var(--wh-brown-mid); font-size: 18px; } .st-wh-seal.r-none i { color: var(--wh-brown-mid); }
              .st-wh-seal-empty { display: flex; gap: 11px; align-items: center; }
              .st-wh-seal-body { flex: 1; min-width: 0; }
              .st-wh-seal-world { font-size: 13px; font-weight: bold; color: var(--wh-ink2); }
              .st-wh-seal-title { font-size: 11px; color: var(--wh-text2); margin-top: 2px; }
              .st-wh-seal-note { font-size: 11.5px; color: var(--wh-ink); line-height: 1.6; margin-top: 3px; }

              /* ---- 快穿局排行榜 ---- */
              .st-wh-rank-unlisted { font-size: 9.5px; color: var(--wh-text-sub); text-align: center; letter-spacing: 4px; margin: 8px 0 5px; }
              .st-wh-rank-gap { text-align: center; font-size: 10px; color: var(--wh-brown-mid); letter-spacing: 2px; padding: 3px 0 5px; }
              .st-wh-rank-note { font-size: 10.5px; color: var(--wh-text-sub); margin-bottom: 6px; line-height: 1.5; }
              .st-wh-rank-row {
                display: flex; align-items: center; gap: 7px; padding: 5px 7px; border-radius: 5px;
                background: var(--wh-edge); border: 1px solid var(--wh-chip-bd); margin-bottom: 4px;
              }
              .st-wh-rank-row.me { background: var(--wh-chip-bg); border-color: var(--wh-brown-mid); }
              .st-wh-medal {
                flex: 0 0 auto; width: 19px; height: 19px; border-radius: 50%; display: flex; align-items: center;
                justify-content: center; font-size: 10.5px; font-weight: bold; color: #fff;
              }
              .st-wh-medal.m1 { background: linear-gradient(180deg,var(--wh-border),var(--wh-text-sub)); }
              .st-wh-medal.m2 { background: linear-gradient(180deg,var(--wh-chip-bg),var(--wh-border-mute)); }
              .st-wh-medal.m3 { background: linear-gradient(180deg,var(--wh-border),var(--wh-text-sub)); }
              .st-wh-rank-no { flex: 0 0 auto; width: 19px; text-align: center; font-size: 10.5px; color: var(--wh-text-sub); }
              .st-wh-rank-id { flex: 0 0 auto; font-size: 9.5px; color: var(--wh-text-sub); background: var(--wh-chip-bg); border-radius: 3px; padding: 0 3px; }
              .st-wh-rank-name { flex: 1; min-width: 0; font-size: 12px; color: var(--wh-ink2); display: flex; align-items: baseline; gap: 5px; overflow: hidden; }
              .st-wh-rank-title { font-size: 9.5px; color: var(--wh-text-sub); white-space: nowrap; }
              .st-wh-rank-coin { flex: 0 0 auto; font-size: 11.5px; color: var(--wh-text2); font-weight: bold; }

              /* ---- 帖子详情层 ---- */
              .st-wh-post-layer {
                position: absolute; inset: 0; z-index: 40; display: none; flex-direction: column;
                background: linear-gradient(180deg,var(--wh-surface),var(--wh-chip-bg));
              }
              .st-wh-post-layer.open { display: flex; }
              .st-wh-pd-head {
                display: flex; align-items: center; gap: 8px; padding: 9px 11px;
                background: linear-gradient(180deg,var(--wh-chip-bg),var(--wh-chip-bg)); border-bottom: 2px solid var(--wh-text-sub);
              }
              .st-wh-pd-author { font-size: 11px; color: var(--wh-text2); }
              .st-wh-pd-scroll {
                flex: 1; overflow-y: auto; padding: 11px;
                -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
              }
              .st-wh-pd-loading {
                display: flex; align-items: center; gap: 4px; padding: 8px 9px;
                font-size: 11px; color: var(--wh-text-sub); background: var(--wh-surface); border: 1px dashed var(--wh-chip-bd); border-radius: 5px;
              }
              .st-wh-pd-loading i {
                width: 4px; height: 4px; border-radius: 50%; background: var(--wh-brown-mid);
                animation: st-wh-blink 1.1s infinite ease-in-out;
              }
              .st-wh-pd-loading i:nth-child(2) { animation-delay: .18s; }
              .st-wh-pd-loading i:nth-child(3) { animation-delay: .36s; }
              @keyframes st-wh-blink { 0%,80%,100% { opacity: .25; } 40% { opacity: 1; } }
              .st-wh-pd-title { font-size: 15px; font-weight: bold; color: var(--wh-ink2); line-height: 1.5; }
              .st-wh-pd-text { font-size: 12.5px; color: var(--wh-ink); line-height: 1.8; margin-top: 8px; white-space: pre-wrap; }
              .st-wh-pd-meta { display: flex; align-items: center; gap: 10px; margin-top: 10px; padding-bottom: 9px; border-bottom: 2px dotted var(--wh-chip-bd); font-size: 11px; color: var(--wh-text-sub); }
              .st-wh-pd-like {
                font-family: inherit; font-size: 11.5px; color: var(--wh-red-deep); background: var(--wh-surface);
                border: 1px solid var(--wh-chip-bd); border-radius: 999px; padding: 2px 10px; cursor: pointer;
              }
              .st-wh-pd-sec { font-size: 11px; font-weight: bold; color: var(--wh-text2); margin: 11px 0 7px; letter-spacing: 1px; }
              .st-wh-pd-cmt-row { background: var(--wh-edge); border: 1px solid var(--wh-chip-bd); border-radius: 5px; padding: 7px 9px; margin-bottom: 6px; }
              .st-wh-pd-cmt-row.mine { background: var(--wh-chip-bg); border-color: var(--wh-brown-mid); }
              .st-wh-pd-cmt-head { font-size: 10px; color: var(--wh-text-sub); margin-bottom: 2px; }
              .st-wh-pd-cmt-text { font-size: 12px; color: var(--wh-ink); line-height: 1.65; }
              .st-wh-pd-foot {
                display: flex; gap: 7px; align-items: center; padding: 9px 10px;
                background: var(--wh-chip-bg); border-top: 2px solid var(--wh-text-sub);
              }
              .st-wh-pd-foot input {
                flex: 1; min-width: 0; font-family: inherit; font-size: 12px; padding: 7px 9px;
                border: 1px solid var(--wh-border); border-radius: 5px; background: var(--wh-edge); color: var(--wh-ink);
              }
              .st-wh-atme-dot { margin-left: auto; font-size: 9.5px; color: var(--wh-text2); background: var(--wh-chip-bg); border: 1px solid var(--wh-chip-bd); border-radius: 999px; padding: 0 6px; }

              .st-wh-forum-err {
                background: var(--wh-surface); border: 1px solid var(--wh-brown-mid); border-left: 4px solid var(--wh-red-deep);
                border-radius: 4px; color: var(--wh-red-dark); font-size: 11.5px; line-height: 1.6;
                padding: 7px 9px; margin-bottom: 8px;
              }

              /* ---- 论坛 @ ---- */
              .st-wh-mention { color: var(--wh-text2); font-weight: bold; background: var(--wh-surface); border-radius: 3px; padding: 0 2px; }
              .st-wh-atbar { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-top: 5px; }
              .st-wh-atlabel { font-size: 10.5px; color: var(--wh-text-sub); margin-right: 1px; }
              .st-wh-atchip {
                font-family: inherit; font-size: 10.5px; color: var(--wh-text2); background: var(--wh-chip-bg); border: 1px solid var(--wh-chip-bd); border-radius: 999px; padding: 1px 7px; cursor: pointer;
              }
              .st-wh-atchip:active { background: var(--wh-chip-bg-deep); }

              .st-wh-hero-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
              .st-wh-hero-btn {
                background: linear-gradient(180deg,var(--wh-edge) 0%,var(--wh-chip-bg) 100%);
                border: 2px solid var(--wh-border); box-shadow: inset 0 2px 0 #FFFFFF, 0 3px 0 var(--wh-border);
                color: var(--wh-text); padding: 8px 10px; border-radius: 4px; font-size: 13px; font-weight: bold;
                cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 4px; transition: all .1s;
              }
              .st-wh-hero-btn:hover { filter: brightness(1.06); transform: translateY(1px); }
              .st-wh-hero-btn.danger { background: linear-gradient(180deg,var(--wh-pink-bg) 0%,var(--wh-pink) 100%); }
              .st-wh-hero-btn span.sub { font-size: 11px; font-weight: normal; color: var(--wh-ink); }

              .st-wh-sec-label { background: var(--wh-text); color: var(--wh-surface); padding: 4px 10px; font-size: 12px; font-weight: bold; border-radius: 3px; display: inline-block; align-self: flex-start; }
              .st-wh-shop-tabs { display: flex; gap: 6px; margin-bottom: 8px; }
              .st-wh-shop-tab {
                flex: 1 1 0; padding: 7px 0; font-size: 13px; font-weight: bold; cursor: pointer;
                background: var(--wh-chip-bg); color: var(--wh-text2); border: 2px solid var(--wh-text); border-radius: 4px;
                box-shadow: inset 0 1px 0 var(--wh-edge);
              }
              .st-wh-shop-tab.on { background: var(--wh-brown-mid); color: var(--wh-ink); box-shadow: inset 0 -2px 0 var(--wh-border); }
              .st-wh-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(155px, 1fr)); gap: 8px; }

              /* 原作类型：4-4-3 十一格 */
              .st-wh-grid4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
              .st-wh-gbtn {
                background: var(--wh-edge); border: 2px solid var(--wh-border); box-shadow: inset 0 -2px 0 var(--wh-chip-bd), 0 2px 0 var(--wh-border);
                color: var(--wh-text); padding: 4px 1px; font-size: 10.5px; line-height: 1.2; text-align: center;
                cursor: pointer; border-radius: 4px; min-height: 42px;
                display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px;
                white-space: nowrap; transition: all .1s;
              }
              .st-wh-gbtn span:first-child { font-size: 13px; line-height: 1; }
              .st-wh-gbtn.on { background: var(--wh-accent-bg2); border-color: var(--wh-accent-deep); box-shadow: inset 0 -2px 0 var(--wh-accent-lt), 0 2px 0 var(--wh-accent-deep); color: var(--wh-ink2); font-weight: bold; }
              .st-wh-gbtn:active { transform: translateY(1px); }
              .st-wh-grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }

              .st-wh-item-btn {
                background: var(--wh-edge); border: 2px solid var(--wh-border); box-shadow: inset 0 -2px 0 var(--wh-chip-bd), 0 2px 0 var(--wh-border);
                color: var(--wh-text); padding: 8px 10px; font-size: 12px; text-align: left; cursor: pointer;
                border-radius: 4px; transition: all .1s; display: flex; flex-direction: column; gap: 3px;
              }
              .st-wh-item-btn:hover { background: var(--wh-chip-bg); }
              .st-wh-item-btn.selected { background: var(--wh-accent-bg2); color: var(--wh-ink2); border-color: var(--wh-accent-deep); box-shadow: inset 0 2px 4px rgba(110,90,130,.18); }
              .st-wh-item-btn .tag { font-size: 10px; opacity: .8; }

              .st-wh-composer { background: var(--wh-surface); border: 2px solid var(--wh-border); padding: 10px; border-radius: 4px; margin-top: auto; display: flex; flex-direction: column; gap: 8px; box-shadow: inset 0 1px 0 #FFFFFF; }
              .st-wh-input, .st-wh-textarea {
                width: 100%; box-sizing: border-box; background: var(--wh-paper); border: 2px solid var(--wh-border);
                padding: 7px 10px; font-family: inherit; font-size: 12px; color: var(--wh-ink2); border-radius: 3px;
              }
              .st-wh-submit-btn {
                white-space: nowrap;
                background: linear-gradient(180deg,var(--wh-accent-bg) 0%,var(--wh-accent-lt) 100%);
                border: 2px solid var(--wh-accent-deep); box-shadow: inset 0 2px 0 var(--wh-tint), 0 3px 0 var(--wh-accent-deep);
                color: var(--wh-ink2); padding: 8px 10px; font-size: 12.5px; font-weight: bold; border-radius: 4px; cursor: pointer; text-align: center;
              }
              .st-wh-submit-btn:hover { filter: brightness(1.08); }
              .st-wh-submit-btn:active { transform: translateY(2px); box-shadow: none; }

              .st-wh-card { background: linear-gradient(180deg,var(--wh-paper),var(--wh-surface)); box-shadow: inset 0 1px 0 #FFFFFF, 0 1px 2px rgba(120,95,80,.08); border: 2px solid var(--wh-border); border-left: 6px solid var(--wh-accent-lt); padding: 10px 12px; border-radius: 4px; font-size: 12px; line-height: 1.65; }

              .st-wh-quest-card { background: var(--wh-surface); border: 2px solid var(--wh-text); border-radius: 4px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
              .st-wh-quest-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
              .st-wh-quest-title { font-weight: bold; font-size: 13px; color: var(--wh-ink2); }
              .st-wh-quest-meta { font-size: 11px; color: var(--wh-text); display: flex; gap: 10px; flex-wrap: wrap; }
              .st-wh-mini-btn {
                background: var(--wh-green-deep); border: 2px solid var(--wh-green-ink); color: #FFF; font-weight: bold;
                font-size: 11px; padding: 3px 8px; border-radius: 3px; cursor: pointer; white-space: nowrap;
                box-shadow: inset 0 1px 0 rgba(255,255,255,.4), 0 1px 0 rgba(0,0,0,.2);
              }
              .st-wh-mini-btn:hover { filter: brightness(1.08); }
              .st-wh-mini-btn.armed, .st-wh-back-btn.armed, .st-wh-hero-btn.armed { outline: 3px solid var(--wh-red-deep); outline-offset: 2px; animation: whArm .5s ease infinite alternate; }
              @keyframes whArm { from { filter: brightness(1); } to { filter: brightness(1.12); } }
              .st-wh-mini-btn.gray { background: var(--wh-brown-mid); border-color: var(--wh-text2); }
              .st-wh-mini-btn.red { background: var(--wh-red); border-color: var(--wh-red-dark); }
              .st-wh-mini-btn.amber { background: var(--wh-text-sub); border-color: var(--wh-ink); }
              .st-wh-mini-btn.box { background: var(--wh-pink-deep); border-color: var(--wh-plum); }

              .st-wh-bag-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
              .st-wh-bag-slot {
                background: var(--wh-border); border: 2px solid var(--wh-ink); box-shadow: inset 0 2px 4px rgba(0,0,0,.2);
                min-height: 54px; padding: 8px; font-size: 12px; font-weight: bold;
                display: flex; flex-direction: column; align-items: center; justify-content: center;
                text-align: center; cursor: pointer; border-radius: 4px;
              }
              .st-wh-bag-slot:hover { background: var(--wh-chip-bg); }
              .st-wh-bag-slot.selected { background: var(--wh-surface); border: 3px solid var(--wh-text2); }
              .st-wh-bag-slot.limited { background: var(--wh-chip-bg); }

              .st-wh-lock {
                background: var(--wh-chip-bg); border: 2px dashed var(--wh-text2); border-radius: 4px;
                padding: 12px; text-align: center; font-size: 12px;
                font-weight: bold; color: var(--wh-text); line-height: 1.7;
              }
              .st-wh-locked { opacity: .4; pointer-events: none; filter: grayscale(.55); }

              .st-wh-settings-row { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; background: var(--wh-chip-bg); border: 2px solid var(--wh-text); padding: 8px 12px; border-radius: 4px; font-size: 12px; }
              .st-wh-switch-label { display: flex; align-items: center; gap: 6px; cursor: pointer; font-weight: bold; }

              .st-wh-form { display: flex; flex-direction: column; gap: 8px; }
              .st-wh-form-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
              .st-wh-form-label { font-size: 12px; font-weight: bold; color: var(--wh-ink); min-width: 66px; }
              .st-wh-hint { font-size: 11px; color: var(--wh-text); line-height: 1.6; }

              .st-wh-api-item { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: var(--wh-surface); border: 2px solid var(--wh-text); border-radius: 4px; padding: 8px 10px; font-size: 12px; }
              .st-wh-api-item.active { background: var(--wh-chip-bg); border-color: var(--wh-text2); }

              .st-wh-sys-card { background: var(--wh-surface); border: 2px solid var(--wh-text); border-radius: 4px; padding: 12px; display: flex; gap: 12px; align-items: flex-start; font-size: 12px; }
              .st-wh-sys-avatar { width: 56px; height: 56px; border-radius: 50%; background: var(--wh-ink); color: var(--wh-chip-bg); display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: bold; flex-shrink: 0; padding: 0; border: 2px solid var(--wh-text); cursor: pointer; overflow: hidden; font-family: inherit; }
              .st-wh-sys-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
              .st-wh-sys-line { background: var(--wh-chip-bg); border-left: 4px solid var(--wh-text); padding: 6px 10px; border-radius: 3px; font-style: italic; }

              .st-wh-lore-card { border-left-color: var(--wh-gold-deep); }
              .st-wh-lore-world { font-size: 12px; color: var(--wh-ink2); font-weight: normal; line-height: 1.75; margin-bottom: 6px; }
              .st-wh-cast-card { border-left-color: var(--wh-text-sub); }
              .st-wh-fold { border: 1px solid var(--wh-brown-mid); border-radius: 5px; background: var(--wh-surface); margin-bottom: 8px; overflow: hidden; }
              .st-wh-fold > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 6px; padding: 8px 9px; background: var(--wh-chip-bg); font-size: 12px; font-weight: bold; color: var(--wh-ink); }
              .st-wh-fold > summary::-webkit-details-marker { display: none; }
              .st-wh-fold > summary::before { content: '▸'; font-size: 10px; color: var(--wh-text2); }
              .st-wh-fold[open] > summary::before { content: '▾'; }
              .st-wh-fold[open] > summary { border-bottom: 1px solid var(--wh-border); }
              .st-wh-fold-t { flex: 0 0 auto; white-space: nowrap; }
              .st-wh-fold-v { margin-left: auto; max-width: 46%; font-weight: normal; font-size: 11px; color: var(--wh-text2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
              .st-wh-fold-body { padding: 9px; }
              .st-wh-cast-head { display: flex; align-items: baseline; gap: 6px; margin-bottom: 4px; }
              .st-wh-cast-name { font-weight: bold; font-size: 14px; color: var(--wh-ink2); }
              .st-wh-cast-role { font-size: 11px; color: var(--wh-text2); }
              .st-wh-cast-line { font-size: 12px; color: var(--wh-ink); line-height: 1.65; }
              .st-wh-cast-line b { color: var(--wh-text2); margin-right: 4px; }
              @media (max-width: 680px) {
                #st-wh-modal-wrap { width: 96vw; height: 88vh; }
                .st-wh-body { flex-direction: column; }
                .st-wh-bag-grid { grid-template-columns: repeat(3, 1fr); }
                .st-wh-hero-actions { grid-template-columns: 1fr; }
              }

              /* ============================================================
               * v1.6.0 · 简约主题层（只覆盖观感，不动任何结构与位置）
               * 想退回原样：把这一整段删掉即可，其余样式原封不动。
               * 做法：先把三套配色的变量统一成中性色，再把「厚边 + 纸感 + 渐变 + 内阴影」
               * 换成「细线 + 白底 + 圆角 + 留白」。
               * ============================================================ */
              :root,
              html[data-wh-theme],
              #st-wh-modal-wrap,
              #st-wh-modal-wrap[data-theme] {
                --wh-ink: #2B2B27;
                --wh-ink2: #1B1B18;
                --wh-text: #4C4C46;
                --wh-text2: #6B6B63;
                --wh-text-sub: #8C8C84;
                --wh-paper: #FFFFFF;
                --wh-shell: #FFFFFF;
                --wh-surface: #FAFAF8;
                --wh-surface-hi: #F6F6F3;
                --wh-surface-top: #FFFFFF;
                --wh-border: #EAEAE4;
                --wh-border-mute: #E4E4DE;
                --wh-brown-mid: #EDEDE7;
                --wh-edge: #FFFFFF;
                --wh-edge-brown: #EDEDE7;
                --wh-wood: #F7F7F4;
                --wh-title-b: #2B2B27;
                --wh-chip-bg: #F5F5F2;
                --wh-chip-bg-deep: #ECECE7;
                --wh-chip-bd: #E8E8E2;
                --wh-chip-slot: #F8F8F5;
                --wh-chip-gold-bg: #F5F5F2;
                --wh-chip-gold-bd: #E8E8E2;
                --wh-chip-warn-bg: #FFF7E8;
                --wh-chip-warn-bd: #EFDCB4;
                --wh-accent-bg: #EFEDFE;
                --wh-accent-bg2: #E3E0FD;
                --wh-accent-deep: #6A5AE0;
                --wh-accent-lt: #B7AFF2;
                --wh-gold: #6A5AE0;
                --wh-gold-bg: #F0EEFE;
                --wh-gold-deep: #5C4CD4;
                --wh-gold-lt: #C7C0F6;
                --wh-fill: #EFEDFE;
                --wh-fill-lt: #F5F3FE;
                --wh-tint: #F7F7F4;
                --wh-tint2: #F0F0EC;
                --wh-blue: #96A6C4;
                --wh-blue-deep: #56698C;
                --wh-green: #B6D2C1;
                --wh-green-bg: #EAF4EE;
                --wh-green-dark: #3E7157;
                --wh-green-deep: #58916F;
                --wh-green-ink: #2F5943;
                --wh-pink: #E9C6CE;
                --wh-pink-bg: #FBEDF0;
                --wh-pink-deep: #C98F9F;
                --wh-plum: #6E5A66;
                --wh-red: #D08A95;
                --wh-red-dark: #8E4F5B;
                --wh-red-deep: #B26876;
                --wh-red-ink: #6B333E;
              }

              /* 三套主题共用同一套白底细线，只有强调色不同；默认为灰 */
              :root,
              html[data-wh-theme="stone"],
              #st-wh-modal-wrap,
              #st-wh-modal-wrap[data-theme="stone"] {
                --wh-accent-bg: #F1F2F4; --wh-accent-bg2: #E6E8EC;
                --wh-accent-deep: #6E7076; --wh-accent-lt: #C3C7CE;
                --wh-gold: #6E7076; --wh-gold-bg: #F4F5F7; --wh-gold-deep: #5B5D62; --wh-gold-lt: #CBD0D6;
                --wh-fill: #F1F2F4; --wh-fill-lt: #F8F9FA;
                --wh-blue: #C0C4CB; --wh-blue-deep: #AEB3BB;
              }
              html[data-wh-theme="purple"],
              #st-wh-modal-wrap[data-theme="purple"] {
                --wh-accent-bg: #EFEDFE; --wh-accent-bg2: #E1DDFC;
                --wh-accent-deep: #6A5AE0; --wh-accent-lt: #C4BCF4;
                --wh-gold: #6A5AE0; --wh-gold-bg: #F2F0FE; --wh-gold-deep: #5C4CD4; --wh-gold-lt: #CAC3F6;
                --wh-fill: #EFEDFE; --wh-fill-lt: #F6F4FE;
                --wh-blue: #B9B0F1; --wh-blue-deep: #A79CEC;
              }
              html[data-wh-theme="pink"],
              #st-wh-modal-wrap[data-theme="pink"] {
                --wh-accent-bg: #FBEDF2; --wh-accent-bg2: #F7DDE7;
                --wh-accent-deep: #C9648A; --wh-accent-lt: #E8AEC2;
                --wh-gold: #C9648A; --wh-gold-bg: #FCF1F5; --wh-gold-deep: #B4547A; --wh-gold-lt: #EDC2D1;
                --wh-fill: #FBEDF2; --wh-fill-lt: #FDF5F8;
                --wh-blue: #E3A5BA; --wh-blue-deep: #D68CA7;
              }
              /* 旧存档：blue / mint 归灰，classic 归粉 */
              html[data-wh-theme="blue"], #st-wh-modal-wrap[data-theme="blue"],
              html[data-wh-theme="mint"], #st-wh-modal-wrap[data-theme="mint"] { --wh-accent-bg:#F1F2F4; --wh-accent-deep:#6E7076; --wh-accent-lt:#C3C7CE; --wh-fill:#F1F2F4; --wh-fill-lt:#F8F9FA; --wh-blue:#C0C4CB; --wh-blue-deep:#AEB3BB; }
              html[data-wh-theme="classic"], #st-wh-modal-wrap[data-theme="classic"] { --wh-accent-bg:#FBEDF2; --wh-accent-deep:#C9648A; --wh-accent-lt:#E8AEC2; --wh-fill:#FBEDF2; --wh-fill-lt:#FDF5F8; --wh-blue:#E3A5BA; --wh-blue-deep:#D68CA7; }

              #st-wh-modal-wrap {
                background: #FFFFFF;
                border: 1px solid var(--wh-border);
                border-radius: 18px;
                box-shadow: 0 18px 48px rgba(28,28,24,.20);
                font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', system-ui, sans-serif;
              }
              .st-wh-titlebar {
                background: #FFFFFF; color: var(--wh-ink);
                border-bottom: 1px solid var(--wh-border);
                box-shadow: none; padding: 14px 15px;
              }
              .st-wh-title-left { text-shadow: none; font-size: 16px; font-weight: 600; letter-spacing: .4px; }
              .st-wh-title-right { gap: 8px; }
              .st-wh-burger-btn { border: 1px solid var(--wh-border) !important; border-radius: 10px; width: 30px; height: 30px; }
              .st-wh-burger i { background: var(--wh-text); height: 2px; }
              .st-wh-coin-pill {
                background: var(--wh-chip-bg); border: 1px solid var(--wh-border);
                border-radius: 999px; color: var(--wh-ink); font-weight: 600;
                padding: 4px 12px 4px 10px;
              }
              .st-wh-icon-btn, .st-wh-close-btn {
                background: var(--wh-chip-bg); border: 1px solid var(--wh-border);
                border-radius: 10px; color: var(--wh-text2); box-shadow: none;
                width: 30px; height: 30px; font-weight: 500;
              }
              .st-wh-icon-btn:hover, .st-wh-close-btn:hover { background: var(--wh-chip-bg-deep); color: var(--wh-ink); }
              .st-wh-close-btn { color: #A2697A; }

              .st-wh-body {
                background: #FFFFFF; border: none; border-radius: 0;
                box-shadow: none; margin: 0;
              }
              .st-wh-content {
                background: #FFFFFF; padding: 12px 16px 20px; gap: 14px;
              }
              .st-wh-page-header { border-bottom: 1px solid var(--wh-border); padding-bottom: 10px; }
              .st-wh-page-title { font-size: 16px; font-weight: 600; letter-spacing: .2px; padding-left: 10px; }
              .st-wh-page-title::before {
                width: 3px; height: 14px; border-radius: 2px;
                background: var(--wh-accent-deep); box-shadow: none;
              }
              .st-wh-back-btn {
                background: var(--wh-chip-bg); border: 1px solid var(--wh-border);
                color: var(--wh-text); border-radius: 10px; padding: 5px 12px; font-weight: 500;
              }
              .st-wh-back-btn:hover { background: var(--wh-chip-bg-deep); color: var(--wh-ink); }

              /* 卡片：去掉厚边、内阴影、渐变，统一成白底细线大圆角 */
              .st-wh-profile-card,
              .st-wh-npc-card,
              .st-wh-npc-card2,
              .st-wh-quest-card,
              .st-wh-desire-box,
              .st-wh-api-item,
              .st-wh-sys-card,
              .st-wh-forum-post,
              .st-wh-pending,
              .st-wh-tier-card,
              .st-wh-mode-card,
              .st-wh-radio-card,
              .st-wh-hero-card {
                background: #FFFFFF !important;
                border: 1px solid var(--wh-border) !important;
                border-radius: 14px !important;
                box-shadow: none !important;
              }
              .st-wh-desire-box { border-left: 3px solid var(--wh-accent-deep) !important; }
              .st-wh-lore-card { border-left: 3px solid var(--wh-accent-lt) !important; }
              .st-wh-cast-card { border-left: 3px solid var(--wh-border) !important; }

              .st-wh-fold {
                border: 1px solid var(--wh-border); border-radius: 14px;
                background: #FFFFFF; overflow: hidden;
              }
              .st-wh-fold > summary {
                background: #FFFFFF; border-bottom: 1px solid transparent;
                padding: 10px 12px; color: var(--wh-ink);
              }
              .st-wh-fold[open] > summary { border-bottom-color: var(--wh-border); }
              .st-wh-fold > summary::before { color: var(--wh-text-sub); }
              .st-wh-fold-body { padding: 12px; }

              .st-wh-npc-ava {
                background: var(--wh-chip-bg); border: 1px solid var(--wh-border);
                border-radius: 12px; color: var(--wh-text);
              }
              .st-wh-npc-note { border-left: 2px solid var(--wh-border); }
              .st-wh-npc-lock-tip {
                background: var(--wh-surface); border: 1px dashed var(--wh-border);
                border-radius: 12px;
              }
              .st-wh-sys-line {
                background: var(--wh-surface); border-left: 3px solid var(--wh-accent-lt);
                border-radius: 10px;
              }
              .st-wh-sys-avatar { border: 1px solid var(--wh-border); background: var(--wh-chip-bg); color: var(--wh-text); }

              /* 头像本体：去掉旧的黑粗边与内阴影，让「头像框」成为唯一焦点 */
              .st-wh-avatar-box {
                background: var(--wh-chip-bg); border: 1px solid var(--wh-border);
                border-radius: 12px; box-shadow: none; color: var(--wh-text);
              }
              .st-wh-avatar-box:hover { filter: none; }

              /* 浮层：头像选择、禁选、编辑人物 统一成白卡细线 */
              .st-wh-av-layer, .st-wh-npcedit-ov { background: rgba(28,28,26,.32); }
              .st-wh-av-pop, .st-wh-npcedit {
                background: #FFFFFF; border: 1px solid var(--wh-border);
                border-radius: 16px; box-shadow: 0 10px 28px rgba(0,0,0,.10);
              }
              .st-wh-av-emoji { border-radius: 10px; }

              /* 禁选浮层里的选项块 */              /* 禁选浮层里的选项块 */
              .st-wh-ban-wrap { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; }
              .st-wh-ban-chip {
                font-size: 12px; padding: 5px 10px; border-radius: 9px;
                border: 1px solid var(--wh-border); background: var(--wh-chip-bg);
                color: var(--wh-text); cursor: pointer; font-family: inherit; line-height: 1.3;
              }
              .st-wh-ban-chip.off {
                background: #F7F7F4; color: var(--wh-text-sub);
                border-style: dashed; text-decoration: line-through;
              }
              /* 框压实一点，白底上才看得见是哪一档 */
              .st-wh-frame.f-rank1 { border: 2px solid #C79A3E; box-shadow: inset 0 0 0 1px #F5E6C2; }
              .st-wh-frame.f-rank2 { border: 2px solid #A6AFBB; box-shadow: inset 0 0 0 1px #E9EDF2; }

              /* 按钮：一律细线浅底，圆角 10，去掉立体厚边 */
              .st-wh-mini-btn,
              .st-wh-gbtn,
              .st-wh-item-btn,
              .st-wh-submit-btn,
              .st-wh-choice-btn,
              .st-wh-shop-tab,
              .st-wh-navcell,
              .st-wh-hero-btn {
                background: var(--wh-chip-bg) !important;
                border: 1px solid var(--wh-border) !important;
                border-radius: 10px !important;
                box-shadow: none !important;
                color: var(--wh-text) !important;
                font-weight: 500;
              }
              .st-wh-mini-btn:hover,
              .st-wh-gbtn:hover,
              .st-wh-item-btn:hover,
              .st-wh-submit-btn:hover,
              .st-wh-choice-btn:hover,
              .st-wh-shop-tab:hover,
              .st-wh-navcell:hover { background: var(--wh-chip-bg-deep) !important; color: var(--wh-ink) !important; }

              /* 选中态：上面那批 !important 会盖掉原来的选中样式，这里补回来，白底上要看得见 */
              .st-wh-item-btn.selected,
              .st-wh-gbtn.on,
              .st-wh-mini-btn.on,
              .st-wh-shop-tab.on,
              .st-wh-navcell.on {
                background: var(--wh-accent-bg) !important;
                border-color: var(--wh-accent-deep) !important;
                color: var(--wh-accent-deep) !important;
                box-shadow: inset 0 0 0 1px var(--wh-accent-deep) !important;
                font-weight: 600;
              }
              .st-wh-item-btn.selected strong { color: var(--wh-accent-deep) !important; }
              .st-wh-item-btn.selected .tag { color: var(--wh-text2) !important; }
              .st-wh-bag-slot.selected { border: 2px solid var(--wh-accent-deep) !important; background: var(--wh-accent-bg) !important; }
              .st-wh-av-emoji.on { outline: 2px solid var(--wh-accent-deep); background: var(--wh-accent-bg); }
              .st-wh-api-item.active { background: var(--wh-accent-bg) !important; border-color: var(--wh-accent-deep) !important; }
              .st-wh-submit-btn, .st-wh-hero-btn { background: var(--wh-accent-bg) !important; color: var(--wh-accent-deep) !important; border-color: var(--wh-accent-lt) !important; }

              .st-wh-tagbadge { border-radius: 999px; }
              .st-wh-vit-bar, .st-wh-vit-bar > i, .st-wh-bar, .st-wh-bar > i { border-radius: 999px; }
              .st-wh-cond-chip { border-radius: 999px; }

              #st-wh-modal-wrap input, #st-wh-modal-wrap textarea, #st-wh-modal-wrap select, #st-wh-modal-wrap .st-wh-input {
                background: #FFFFFF !important;
                border: 1px solid var(--wh-border) !important;
                border-radius: 10px !important;
                color: var(--wh-ink) !important;
              }
              .st-wh-seal, .st-wh-medal { box-shadow: none; }

              /* ===== 内容区滚动 + 翻页（v1.7.6） ===== */
              .st-wh-content {
                overflow-y: auto !important;
                -webkit-overflow-scrolling: touch;
                overscroll-behavior: contain;
                touch-action: pan-y;
                padding-right: 22px !important;
              }
              /* 输入条吸底：滚到底不用找，发送永远在下沿 */
              .st-wh-pane > .st-wh-composer {
                position: sticky; bottom: 0; z-index: 6;
                background: #FFFFFF; margin-top: auto;
                box-shadow: 0 -6px 12px rgba(28,28,24,.05);
              }
              .st-wh-pagenav {
                position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
                z-index: 2147483620; display: flex; flex-direction: column; gap: 8px;
              }
              .st-wh-pagenav[hidden] { display: none; }
              .st-wh-pagenav button {
                width: 30px; height: 30px; border-radius: 50%;
                border: 1px solid var(--wh-border);
                background: rgba(255,255,255,.92);
                color: var(--wh-text2); font-size: 11px; line-height: 1;
                box-shadow: 0 2px 8px rgba(28,28,24,.10);
                display: flex; align-items: center; justify-content: center;
                cursor: pointer; padding: 0;
              }
              .st-wh-pagenav button:active { background: var(--wh-chip-bg-deep); color: var(--wh-ink); }
              @media (max-width: 560px) {
                #st-wh-modal-wrap { max-height: 84vh; }
              }
            `;
            hostDoc.head.appendChild(style);
          }

          // ============================================================
          // 7. 入口：按钮与悬浮球
          // ============================================================
          function isChatView() {
            try {
              const chat = hostDoc.getElementById('chat');
              if (!chat) return true;
              const st = hostWin.getComputedStyle ? hostWin.getComputedStyle(chat) : null;
              if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
              return true;
            } catch (e) {
              return true;
            }
          }

          function applyEntryVisibility() {
            const ball = hostDoc.getElementById('st-wh-float-ball');
            if (ball) {
              const show = !!appState.ui.showFloatBall &&
                (!appState.ui.chatOnly || isChatView()) &&
                !hostDoc.hidden;
              ball.style.display = show ? 'flex' : 'none';
              let dir = 1;
              const bp = appState.ui.ballPos || {};
              const leftRaw = (bp.left && bp.left !== 'auto') ? bp.left : ball.style.left;
              const leftPx = parseFloat(leftRaw);
              if (leftRaw && leftRaw !== 'auto' && !isNaN(leftPx) && leftPx < (hostWin.innerWidth / 2 - 30)) dir = -1;
              ball.style.setProperty('--wh-hide-x', (dir * 21) + 'px');
            }
            syncNativeEntry();
          }

          let _lastNativeVisible = null;
          function syncNativeEntry(force) {
            const vis = !!appState.ui.showNativeBtn;
            if (!force && vis === _lastNativeVisible) return;
            _lastNativeVisible = vis;
            try {
              if (typeof hostWin.replaceScriptButtons === 'function') {
                hostWin.replaceScriptButtons([{ name: '🧭 快穿面板', visible: vis }]);
              }
            } catch (e) {}
            if (force) {
              try {
                const all = hostDoc.querySelectorAll('button, .mes_button, .qr--button');
                all.forEach(function (btn) {
                  if (btn.textContent && btn.textContent.trim() === '🧭 快穿面板') {
                    btn.style.display = vis ? '' : 'none';
                  }
                });
              } catch (e) {}
            }
          }

          function createFloatBall() {
            let ball = hostDoc.getElementById('st-wh-float-ball');
            if (ball) return ball;
            ball = hostDoc.createElement('div');
            ball.id = 'st-wh-float-ball';
            ball.title = '点击打开万界快穿面板（可拖拽）';
            ball.style.top = appState.ui.ballPos.top || '180px';
            if (appState.ui.ballPos.left && appState.ui.ballPos.left !== 'auto') {
              ball.style.left = appState.ui.ballPos.left;
              ball.style.right = 'auto';
            } else {
              ball.style.right = appState.ui.ballPos.right || '24px';
            }
            ball.innerHTML = '<div class="ball-icon">🧭</div>';

            let dragging = false, moved = false, sx = 0, sy = 0, il = 0, it = 0;
            function onStart(e) {
              const p = e.touches ? e.touches[0] : e;
              dragging = true; moved = false; sx = p.clientX; sy = p.clientY;
              ball.classList.add('dragging');
              const r = ball.getBoundingClientRect(); il = r.left; it = r.top;
            }
            function onMove(e) {
              if (!dragging) return;
              const p = e.touches ? e.touches[0] : e;
              const dx = p.clientX - sx, dy = p.clientY - sy;
              if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
              if (!moved) return;
              const nl = Math.max(6, Math.min(hostWin.innerWidth - 60, il + dx));
              const nt = Math.max(6, Math.min(hostWin.innerHeight - 60, it + dy));
              ball.style.left = nl + 'px'; ball.style.top = nt + 'px'; ball.style.right = 'auto';
            }
            function onEnd() {
              if (!dragging) return;
              dragging = false;
              ball.classList.remove('dragging');
              if (moved) {
                const r = ball.getBoundingClientRect();
                const center = r.left + r.width / 2;
                if (center < hostWin.innerWidth / 2) {
                  ball.style.left = '0px'; ball.style.right = 'auto';
                  appState.ui.ballPos = { top: ball.style.top, left: '0px', right: 'auto' };
                } else {
                  ball.style.left = 'auto'; ball.style.right = '0px';
                  appState.ui.ballPos = { top: ball.style.top, left: 'auto', right: '0px' };
                }
                saveState();
                applyEntryVisibility();
              } else {
                openPanel();
              }
            }
            ball.addEventListener('mousedown', onStart);
            onDoc('mousemove', onMove);
            onDoc('mouseup', onEnd);
            ball.addEventListener('touchstart', onStart, { passive: true });
            onDoc('touchmove', onMove, { passive: true });
            onDoc('touchend', onEnd);

            hostDoc.body.appendChild(ball);
            applyEntryVisibility();
            return ball;
          }

          // ============================================================
          // 8. 面板 DOM
          // ============================================================
          let selectedCompass = {
            mode: MODES_LIST[0].name,
            relation: RELATIONS_LIST[0].name,
            placement: PLACEMENTS_LIST[0].name,
            world: WORLDS_LIST[0].name,
            genre: GENRES_LIST[2].name,
            customRelation: '',
            customPlacement: '',
            customGenre: '',
            picked: false
          };
          let selectedBagIndex = 0;
          let editingApiId = '';

          // ============================================================
          // 随机禁选：一键随机时跳过被禁的项（按档存，换档清空）
          // ============================================================
          const BAN_GROUPS = [
            { k: 'world', t: '副本世界' },
            { k: 'relation', t: '宿命关系' },
            { k: 'placement', t: '落点' },
            { k: 'genre', t: '原作类型' }
          ];

          function banList(k) {
            const b = appState.compassBan || {};
            return Array.isArray(b[k]) ? b[k].map(String) : [];
          }
          function isBanned(k, name) {
            return banList(k).indexOf(String(name)) >= 0;
          }
          function banCount() {
            return BAN_GROUPS.reduce(function (n, g) { return n + banList(g.k).length; }, 0);
          }
          function toggleBan(k, name) {
            if (!appState.compassBan) appState.compassBan = {};
            const arr = banList(k);
            const i = arr.indexOf(String(name));
            if (i >= 0) arr.splice(i, 1); else arr.push(String(name));
            appState.compassBan[k] = arr;
            saveState();
          }
          // 从池子里随机取一个，跳过被禁的；全被禁了就用整份，不至于抽空
          function pickAllowed(list, k) {
            const pool = list.filter(function (x) { return !isBanned(k, x.name); });
            const use = pool.length ? pool : list;
            return use[Math.floor(Math.random() * use.length)];
          }

          function buildModalDOM() {
            let modal = hostDoc.getElementById('st-wh-modal-wrap');
            if (modal) return modal;
            modal = hostDoc.createElement('div');
            modal.id = 'st-wh-modal-wrap';
            modal.innerHTML = `
              <div class="st-wh-titlebar" id="st-wh-drag-header">
                <button type="button" class="st-wh-icon-btn st-wh-burger-btn" id="st-wh-btn-nav" title="展开/收起页面导航"><span class="st-wh-burger"><i></i><i></i><i></i></span></button>
                <div class="st-wh-title-left"><span>万界快穿系统面板</span></div>
                <div class="st-wh-title-right">
                  <button type="button" class="st-wh-icon-btn" id="st-wh-btn-global-refresh" title="同步全部面板数据（副 API）">↻</button>
                  <span class="st-wh-coin-pill" id="st-wh-top-coins" title="星币余额">★ 800</span>
                  <button type="button" class="st-wh-close-btn" id="st-wh-btn-close" title="关闭">✕</button>
                </div>
              </div>

              <div class="st-wh-body">

                <div class="st-wh-main-col">

                  <div class="st-wh-navmask" id="st-wh-nav-mask"></div>
                  <div class="st-wh-navgrid" id="st-wh-nav-grid"></div>

                  <div class="st-wh-pending" id="st-wh-sync-warn" style="display:none;" title="点一下立即重试">
                    <span id="st-wh-sync-warn-txt">—</span>
                  </div>

                  <div class="st-wh-pending" id="st-wh-pending" style="display:none;">
                    <span id="st-wh-pending-txt">—</span>
                    <button type="button" id="st-wh-pending-send-now" title="让面板重新读一遍最近的正文">🔄 重读面板</button>
                    <button type="button" id="st-wh-pending-clear" style="background:var(--wh-text-sub);" title="清空待同步">✕</button>
                  </div>

                  <div class="st-wh-pending" id="st-wh-keyprop-prompt" style="display:none;flex-direction:column;align-items:flex-start;border-left-color:var(--wh-text2);background:var(--wh-chip-bg);"></div>

                  <div class="st-wh-content">
                    <!-- 首页 -->
                    <div class="st-wh-pane active" id="st-wh-pane-home">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title"><span class="st-wh-ico">◆</span> 跨界领主档案</span>
                      </div>

                      <div id="st-wh-bind-card"></div>

                      <div class="st-wh-profile-card">
                        <div class="st-wh-profile-top">
                          <div class="st-wh-avatar-box" id="st-wh-home-avatar" title="点击更换头像">🧭</div>
                          <div class="st-wh-profile-name">
                            <div class="st-wh-name-line">
                              <span id="st-wh-home-name" title="点一下听 001 说话">—</span>
                              <span class="st-wh-mode-tag" id="st-wh-home-modetag" style="display:none;"></span>
                              <div class="st-wh-001-bubble" id="st-wh-001-bubble" style="display:none;"><span id="st-wh-001-bubble-txt">—</span></div>
                            </div>
                            <div class="st-wh-title-line" id="st-wh-home-titles">暂无称号</div>
                          </div>
                        </div>
                        <div class="st-wh-avatar-picker" id="st-wh-avatar-picker" style="display:none;"></div>
                        <div class="st-wh-vit">
                          <div class="st-wh-vit-row">
                            <span class="st-wh-vit-label"><span class="st-wh-ico hp">♥</span> 生命</span>
                            <div class="st-wh-vit-bar"><i id="st-wh-hp-fill"></i><span class="st-wh-vit-num" id="st-wh-hp-num">100/100</span></div>
                          </div>
                          <div class="st-wh-vit-row">
                            <span class="st-wh-vit-label"><span class="st-wh-ico sp">✦</span> 体力</span>
                            <div class="st-wh-vit-bar"><i id="st-wh-sp-fill" class="sp"></i><span class="st-wh-vit-num" id="st-wh-sp-num">100/100</span></div>
                          </div>
                          <div class="st-wh-cond-line" id="st-wh-cond-line"><span class="st-wh-cond-chip lv-ok" id="st-wh-home-cond">正常</span></div>
                        </div>
                        <div class="st-wh-line"><span class="st-wh-k">时间</span><span id="st-wh-home-date">未记录</span></div>
                        <div class="st-wh-line"><span class="st-wh-k">场景</span><span id="st-wh-home-scene">—</span></div>
                        <div class="st-wh-line"><span class="st-wh-k">时空</span><span class="st-wh-world-val"><span id="st-wh-home-world">主世界</span><span class="st-wh-world-dot">·</span><span class="st-wh-world-state" id="st-wh-home-status">待机中</span></span></div>
                        <div class="st-wh-line"><span class="st-wh-k">马甲</span><span id="st-wh-home-umask">—</span></div>
                        <div class="st-wh-desire-box">
                          <span class="st-wh-desire-tag">执念</span>
                          <span class="st-wh-desire-pct" id="st-wh-home-desire-pct">—</span>
                          <div class="st-wh-desire-text" id="st-wh-home-desire">未明</div>
                          <div class="st-wh-desire-why" id="st-wh-home-desire-why"></div>
                        </div>
                        <div class="st-wh-record-line">
                          <button type="button" class="st-wh-album-toggle" id="st-wh-btn-album-toggle">通关纪念册 · <span id="st-wh-home-cleared">0</span></button>
                          <button type="button" class="st-wh-album-toggle" id="st-wh-btn-rank-toggle">快穿局排名 · 第 <span id="st-wh-home-rank">—</span> 名</button>
                        </div>
                        <div class="st-wh-album-box" id="st-wh-album-box"></div>
                        <div class="st-wh-album-box" id="st-wh-rank-box">
                          <div class="st-wh-rank-note">按星币结算，论坛里谁赚了谁赔了都会反映在这张表上。</div>
                        </div>
                      </div>

                      <button type="button" class="st-wh-mainline-strip st-wh-choice-strip empty" id="st-wh-choice-strip">
                        <span class="st-wh-ml-icon" id="st-wh-choice-icon">🎯</span>
                        <span class="st-wh-ml-main">
                          <span class="st-wh-ml-title" id="st-wh-choice-title">此刻可做</span>
                          <span class="st-wh-ml-desc" id="st-wh-choice-desc">等系统 001 给出下一步</span>
                        </span>
                        <span class="st-wh-ml-side">
                          <span class="st-wh-ml-go" id="st-wh-choice-go">—</span>
                        </span>
                      </button>
                      <div class="st-wh-choice-list" id="st-wh-choice-list" style="display:none;"></div>

                      <div class="st-wh-sec-label">⚡ 快速行动（点击直接发送并触发剧情）</div>
                      <div class="st-wh-hero-actions">
                        <button type="button" class="st-wh-hero-btn" id="st-wh-quick-random">
                          <span>🎲 随机抽取新世界</span>
                          <span class="sub">一键直发开启随机平行世界</span>
                        </button>
                        <button type="button" class="st-wh-hero-btn danger" id="st-wh-quick-exit">
                          <span>🚪 结算并脱离副本</span>
                          <span class="sub">一键直发结算星币评价并返回主世界</span>
                        </button>
                      </div>

                    </div>

                    <!-- 时空罗盘 -->
                    <div class="st-wh-pane" id="st-wh-pane-compass">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title">🧭 时空罗盘</span>
                        <button type="button" class="st-wh-back-btn" data-goto="home">返回</button>
                      </div>

                      <div id="st-wh-compass-lock" class="st-wh-lock" style="display:none;"></div>

                      <details class="st-wh-fold" open>
                        <summary><span class="st-wh-fold-t">🧠 第一步：记忆继承模式</span><span class="st-wh-fold-v" id="st-wh-fold-v1">—</span></summary>
                        <div class="st-wh-fold-body">
                          <div class="st-wh-grid" id="st-wh-compass-modes"></div>
                        </div>
                      </details>

                      <details class="st-wh-fold">
                        <summary><span class="st-wh-fold-t">💞 第二步：初始宿命关系</span><span class="st-wh-fold-v" id="st-wh-fold-v2">—</span></summary>
                        <div class="st-wh-fold-body">
                          <div class="st-wh-hint" style="text-align:left;margin:0 0 7px;">你与对方在原剧情里是什么关系。</div>
                          <div class="st-wh-grid" id="st-wh-compass-rels"></div>
                          <input type="text" class="st-wh-input" id="st-wh-custom-relation" placeholder="自定义（填写后优先于上方预设）" />
                        </div>
                      </details>

                      <details class="st-wh-fold">
                        <summary><span class="st-wh-fold-t">🎭 第三步：落点</span><span class="st-wh-fold-v" id="st-wh-fold-v3">—</span></summary>
                        <div class="st-wh-fold-body">
                          <div class="st-wh-hint" style="text-align:left;margin:0 0 7px;">你在原剧情里站的位置，参照是原男女主。</div>
                          <div class="st-wh-grid" id="st-wh-compass-placements"></div>
                          <input type="text" class="st-wh-input" id="st-wh-custom-placement" placeholder="自定义（填写后优先于上方预设）" />
                        </div>
                      </details>

                      <details class="st-wh-fold">
                        <summary><span class="st-wh-fold-t">🌍 第四步：选择副本世界</span><span class="st-wh-fold-v" id="st-wh-fold-v4">—</span></summary>
                        <div class="st-wh-fold-body">
                          <div class="st-wh-grid" id="st-wh-compass-worlds"></div>
                        </div>
                      </details>

                      <details class="st-wh-fold">
                        <summary><span class="st-wh-fold-t">📖 第五步：原作类型</span><span class="st-wh-fold-v" id="st-wh-fold-v5">—</span></summary>
                        <div class="st-wh-fold-body">
                          <div class="st-wh-hint" style="text-align:left;margin:0 0 7px;">这个副本的原世界本身是哪种文，决定腔调与关系底色，不决定你自己的感情走向。</div>
                          <div class="st-wh-grid4" id="st-wh-compass-genres"></div>
                          <input type="text" class="st-wh-input" id="st-wh-custom-genre" placeholder="自定义（填写后优先于上方预设）" />
                        </div>
                      </details>

                      <div class="st-wh-composer" id="st-wh-compass-composer">
                        <div><strong>✨ 自定义世界 / 同人设定（可选）：</strong>填写后优先以你的设定开局，可写题材、背景、原作名、时间线、想扮演的身份。</div>
                        <textarea class="st-wh-textarea" id="st-wh-custom-world-input" rows="2" placeholder="例如：某部作品的同人，时间线在结局之后，我是新来的账房先生，他是被软禁的少东家……"></textarea>
                        <textarea class="st-wh-textarea" id="st-wh-compass-preview" rows="3"></textarea>
                        <button type="button" class="st-wh-submit-btn" id="st-wh-compass-send">立即开启新世界（直接发送并触发剧情）</button>
                      </div>

                    </div>

                    <!-- 委托 -->
                    <div class="st-wh-pane" id="st-wh-pane-quest">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title">📜 委托公告板</span>
                        <button type="button" class="st-wh-back-btn" data-goto="home">返回</button>
                      </div>

                      <div class="st-wh-sec-label">🎯 主线（系统发布）</div>
                      <div class="st-wh-card">
                        <div class="st-wh-main-head"><strong id="st-wh-q-main-title">暂无主线</strong><span class="st-wh-main-num" id="st-wh-q-main-reward">0/100</span></div>
                        <div class="st-wh-main-bar"><i id="st-wh-main-fill"></i></div>
                        <div style="margin-top:5px;"><span id="st-wh-q-main-desc">开启副本后自动下发</span></div>
                      </div>

                      <div class="st-wh-sec-label">📌 已接支线（<span id="st-wh-sub-count">0</span>/3）</div>
                      <div id="st-wh-sub-list"></div>

                      <div class="st-wh-sec-label">📜 可接委托（<span id="st-wh-pool-count">0</span>/3）</div>
                      <div id="st-wh-pool-list"></div>

                      <div class="st-wh-composer">
                        <button type="button" class="st-wh-submit-btn" id="st-wh-refresh-commission">在附近打听消息（刷新可接委托）</button>
                        <div class="st-wh-hint">刷新会结合当前题材与最近剧情生成三条新委托，未接取的旧委托作废。纯面板操作。</div>
                        <button type="button" class="st-wh-back-btn" id="st-wh-quest-settle">结算并脱离副本（一键直发）</button>
                      </div>
                    </div>

                    <!-- 商城 -->
                    <div class="st-wh-pane" id="st-wh-pane-shop">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title">🏪 皮埃尔跨界杂货铺</span>
                        <button type="button" class="st-wh-back-btn" data-goto="home">返回</button>
                      </div>

                      <div class="st-wh-shop-tabs">
                        <button type="button" class="st-wh-shop-tab on" data-shop-tab="perm">🛒 常驻</button>
                        <button type="button" class="st-wh-shop-tab" data-shop-tab="sale">⌛ 限时</button>
                      </div>

                      <div id="st-wh-shop-perm">
                        <div class="st-wh-hint" style="text-align:left;margin:0 0 8px;">买进行囊，或当场激活触发剧情</div>
                        <div class="st-wh-grid" id="st-wh-shop-system"></div>
                      </div>

                      <div id="st-wh-shop-sale" style="display:none;"></div>
                    </div>

                    <!-- 行囊 -->
                    <div class="st-wh-pane" id="st-wh-pane-bag">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title">🎒 冒险者行囊（12格）</span>
                        <button type="button" class="st-wh-back-btn" data-goto="home">返回</button>
                      </div>

                      <div class="st-wh-sec-label">📦 背包（点击格子选中）</div>
                      <div class="st-wh-bag-grid" id="st-wh-bag-slots"></div>

                      <div class="st-wh-card" style="background:var(--wh-chip-bg);">
                        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                          <strong>✏️ 编辑选中格：</strong>
                          <input type="text" class="st-wh-input" id="st-wh-bag-edit-input" style="flex:1;min-width:140px;" placeholder="物品名x数量，或填 空置格" />
                          <button type="button" class="st-wh-back-btn" id="st-wh-bag-save-slot">静默保存</button>
                        </div>
                      </div>

                      <div class="st-wh-composer">
                        <div><strong>🪄 行囊操作（混合模式）：</strong>普通物品可下一轮演，关键道具或重要场合可点击立即触发AI当场演绎！</div>
                        <textarea class="st-wh-textarea" id="st-wh-bag-preview" rows="2"></textarea>
                        <div style="display:flex;flex-direction:column;gap:11px;margin-top:2px;">
                          <button type="button" class="st-wh-submit-btn" id="st-wh-bag-trigger-now">立即使用并触发AI当场演绎</button>
                          <button type="button" class="st-wh-back-btn" id="st-wh-bag-send" style="padding:6px 10px;font-size:12px;">下一轮演（挂载至下次聊天）</button>
                        </div>
                      </div>
                    </div>

                    <!-- 系统 001 -->
                    <!-- 人脉雷达 -->
                    <div class="st-wh-pane" id="st-wh-pane-npc">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title">📡 人脉雷达</span>
                        <button type="button" class="st-wh-mini-btn" id="st-wh-npc-rebuild">↻ 重算</button>
                        <button type="button" class="st-wh-back-btn" data-goto="home">返回</button>
                      </div>
                      <div class="st-wh-radar-state" id="st-wh-radar-state">
                        <span id="st-wh-radar-state-txt">当前判定：—</span>
                        <button type="button" class="st-wh-mini-btn" id="st-wh-radar-imhome">我在主世界</button>
                        <button type="button" class="st-wh-mini-btn" id="st-wh-radar-iminst">我在副本</button>
                      </div>
                      <div class="st-wh-npc-count" id="st-wh-npc-count">同场 0 人 · 共 0 人</div>
                      <div class="st-wh-card st-wh-dormant" id="st-wh-radar-dormant" style="display:none;">
                        <div style="font-weight:bold;margin-bottom:6px;">⛔ 你现在在主世界</div>
                        <div class="st-wh-hint" style="text-align:left;margin:0;line-height:1.75;">
                          人脉雷达、世界病征、副本人物册，都只在副本里才有意义——主世界没有「这个世界要塌了」这回事。<br>
                          进副本后这一页自动亮起来；结算脱离后自动黑回去。<br>
                          <span style="opacity:.75;">（判定不对？设置页「🛠 手动修正」勾上「在副本中」就能立刻纠正。）</span>
                        </div>
                      </div>
                      <div id="st-wh-radar-body">
                      <details class="st-wh-fold" id="st-wh-lore-fold">
                        <summary><span class="st-wh-fold-t">🌍 世界概述</span><span class="st-wh-fold-v" id="st-wh-lore-brief">—</span></summary>
                        <div class="st-wh-fold-body">
                          <div class="st-wh-card st-wh-lore-card">
                            <div class="st-wh-lore-head"><span>这个世界</span><span style="display:flex;gap:6px;"><button type="button" class="st-wh-mini-btn" id="st-wh-lore-edit">✎ 编辑</button><button type="button" class="st-wh-mini-btn gray" id="st-wh-lore-clear">🗑 清空</button></span></div>
                            <div class="st-wh-lore-world" id="st-wh-lore-world">—</div>
                            <div class="st-wh-cast-line"><b>病灶</b><span id="st-wh-lore-fault">—</span></div>
                            <div class="st-wh-cast-line"><b>走向</b><span id="st-wh-lore-end">—</span></div>
                            <div id="st-wh-lore-editbox" style="display:none;">
                              <div class="st-wh-hint" style="text-align:left;margin:6px 0;">改完会锁定，之后模型给的世界档案不再覆盖，直到你点「恢复自动」。</div>
                              <textarea class="st-wh-textarea" id="st-wh-lore-e-world" rows="4" placeholder="世界概述"></textarea>
                              <textarea class="st-wh-textarea" id="st-wh-lore-e-fault" rows="2" placeholder="病灶"></textarea>
                              <textarea class="st-wh-textarea" id="st-wh-lore-e-end" rows="2" placeholder="走向"></textarea>
                              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                                <button type="button" class="st-wh-submit-btn" id="st-wh-lore-save" style="flex:1;">保存并锁定</button>
                                <button type="button" class="st-wh-back-btn" id="st-wh-lore-unlock">恢复自动</button>
                              </div>
                            </div>
                          </div>
                        </div>
                      </details>
                      <div class="st-wh-sec-label" style="display:flex;align-items:center;justify-content:space-between;">
                        <span>👥 人物雷达</span>
                        <span style="display:flex;gap:6px;">
                          <button type="button" class="st-wh-mini-btn" id="st-wh-npc-view-map">🗺 地图</button>
                          <button type="button" class="st-wh-mini-btn" id="st-wh-npc-view-list">☰ 列表</button>
                        </span>
                      </div>
                      <div class="st-wh-npc-lock-tip" id="st-wh-npc-lock-tip" style="display:none;">🔒 雷达未接通。他是谁、是不是主线要压的人、能不能攻略、好感到哪了——这些不花钱也看得到。花 250 星币接上之后，才看得到他此刻在哪、在做什么、是什么做派、心里打什么算盘。</div>
                      <div id="st-wh-npc-map" style="display:none;"></div>
                      <div id="st-wh-npc-list"></div>
                      </div>
                    </div>

                    <div class="st-wh-pane" id="st-wh-pane-system">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title">🤖 系统 001</span>
                        <button type="button" class="st-wh-back-btn" data-goto="home">返回</button>
                      </div>

                      <div class="st-wh-sys-card">
                        <button type="button" class="st-wh-sys-avatar" id="st-wh-sys-avatar" title="点一下换头像">01</button>
                        <div style="flex:1;">
                          <div><strong>代号：</strong>001</div>
                          <div><strong>职责：</strong>发布主线 · 刷新委托 · 结算副本 · 播报世界信息</div>
                          <div style="margin-top:6px;"><strong>当前口吻：</strong><span id="st-wh-sys-persona">毒舌</span></div>
                          <div class="st-wh-sys-line" id="st-wh-sys-line" style="margin-top:6px;"></div>
                        </div>
                      </div>

                      <details class="st-wh-fold">
                        <summary><span class="st-wh-fold-t">🎭 选择它的性格</span><span class="st-wh-fold-v" id="st-wh-persona-brief">毒舌</span></summary>
                        <div class="st-wh-fold-body">
                          <div class="st-wh-hint" style="text-align:left;margin:0 0 7px;">切换即刻静默生效，无需剧情解释。</div>
                          <div class="st-wh-grid" id="st-wh-persona-list"></div>
                        </div>
                      </details>

                      <div class="st-wh-sec-label">📡 脑内呼机（在心底直接与 001 对话，点击立即触发回应）</div>
                      <div class="st-wh-composer">
                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                          <button type="button" class="st-wh-mini-btn amber" data-sys-quick="点评处境|评价一下我眼下的处境">喊001点评当前处境</button>
                          <button type="button" class="st-wh-mini-btn amber" data-sys-quick="询问破局|关于原主的执念和当前主线，我下一步从哪儿破局最划算">询问破局建议</button>
                          <button type="button" class="st-wh-mini-btn amber" data-sys-quick="斗嘴|你这破系统是不是又在看我笑话">跟001斗嘴</button>
                        </div>
                        <div style="display:flex;gap:8px;margin-top:4px;">
                          <input type="text" class="st-wh-input" id="st-wh-sys-chat-input" style="flex:1;" placeholder="在脑海中对 001 说点什么（不被副本原住民听见）…" />
                          <button type="button" class="st-wh-submit-btn" id="st-wh-sys-chat-send">脑内传音</button>
                        </div>
                      </div>
                    </div>

                    <!-- 设置 -->
                    <div class="st-wh-pane" id="st-wh-pane-settings">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title">⚙️ 设置</span>
                        <button type="button" class="st-wh-back-btn" data-goto="home">返回</button>
                      </div>

                      <div class="st-wh-card" style="background:var(--wh-chip-bg);">
                        <div style="font-weight:bold;margin-bottom:6px;">🎨 面板外观</div>
                        <div class="st-wh-hint" style="text-align:left;margin:0 0 8px;">同一份面板，三种配色，随时换。</div>
                        <div class="st-wh-grid3" id="st-wh-theme-pick"></div>
                      </div>

                      <div class="st-wh-card" style="background:var(--wh-chip-bg);">
                        <div style="display:flex;align-items:center;gap:8px;">
                          <span style="font-weight:bold;flex:1;">规则体检</span>
                          <button type="button" class="st-wh-back-btn" id="st-wh-check-run">开始体检</button>
                        </div>
                        <div class="st-wh-hint">查副 API 通不通、有没有漏抽的段、正文是不是干净的。</div>
                        <div id="st-wh-check-out" style="margin-top:7px;font-size:11.5px;line-height:1.7;color:var(--wh-ink);"></div>
                      </div>

                      <div class="st-wh-sec-label">🛠 手动修正（改过的字段会被锁住，自动抽取不再覆盖）</div>
                      <div class="st-wh-card" style="background:var(--wh-chip-bg);">
                        <div class="st-wh-form">
                          <div class="st-wh-form-row"><span class="st-wh-form-label">在副本中</span><input type="checkbox" id="st-wh-fix-inst" /><span class="st-wh-hint" style="margin:0;">不勾就是主世界</span></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">副本名</span><input type="text" class="st-wh-input" id="st-wh-fix-world" style="flex:1;" placeholder="留空 / 不勾上面那格 = 主世界" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">所在位置</span><input type="text" class="st-wh-input" id="st-wh-fix-place" style="flex:1;" placeholder="这一楼人在哪（不是副本名）" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">场景</span><input type="text" class="st-wh-input" id="st-wh-fix-scene" style="flex:1;" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">世界时间</span><input type="text" class="st-wh-input" id="st-wh-fix-date" style="flex:1;" placeholder="例如 1927年3月8日 傍晚" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">我在这的身份</span><input type="text" class="st-wh-input" id="st-wh-fix-umask" style="flex:1;" placeholder="姓名 · 身份" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">主线</span><input type="text" class="st-wh-input" id="st-wh-fix-quest" style="flex:1;" /><input type="number" class="st-wh-input" id="st-wh-fix-progress" style="width:78px;" min="0" max="100" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">生命 / 体力</span><input type="number" class="st-wh-input" id="st-wh-fix-hp" style="width:74px;" min="0" max="100" /><input type="number" class="st-wh-input" id="st-wh-fix-sp" style="width:74px;" min="0" max="100" /></div>
                          <div class="st-wh-form-row" style="flex-wrap:wrap;gap:6px;margin-top:4px;">
                            <button type="button" class="st-wh-submit-btn" id="st-wh-fix-save">保存修正</button>
                            <button type="button" class="st-wh-back-btn" id="st-wh-fix-unlock">全部解锁</button>
                            <button type="button" class="st-wh-back-btn" id="st-wh-rebuild" style="background:var(--wh-pink);">按当前正文重建</button>
                          </div>
                          <div class="st-wh-hint" id="st-wh-fix-tip" style="margin-top:8px;">留着不对的数字，只会被下一轮抽得更歪。这里改一次就锁一次，旁边带 🔒 的字段不再跟着正文走。</div>
                        </div>
                      </div>

                      <div class="st-wh-sec-label">🔌 副 API（面板数据靠它读正文抽取，必填）</div>
                      <div id="st-wh-api-list"></div>

                      <details class="st-wh-fold" id="st-wh-api-form-fold">
                        <summary><span class="st-wh-fold-t" id="st-wh-api-form-title">➕ 新增配置</span><span class="st-wh-fold-v" id="st-wh-api-form-tip">点开填写</span></summary>
                        <div class="st-wh-fold-body">
                      <div class="st-wh-card" style="background:var(--wh-chip-bg);">
                        <div class="st-wh-form">
                          <div class="st-wh-form-row"><span class="st-wh-form-label">渠道名</span><input type="text" class="st-wh-input" id="st-wh-api-name" style="flex:1;" placeholder="例如：中转A" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">API 地址</span><input type="text" class="st-wh-input" id="st-wh-api-base" style="flex:1;" placeholder="https://xxx/v1" /></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">API 密钥</span><input type="password" class="st-wh-input" id="st-wh-api-key" style="flex:1;" placeholder="sk-..." /><button type="button" class="st-wh-back-btn" id="st-wh-api-eye">显示</button></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">模型</span><input type="text" class="st-wh-input" id="st-wh-api-model" style="flex:1;" placeholder="模型名" /><button type="button" class="st-wh-back-btn" id="st-wh-api-models">拉取模型</button></div>
                          <div class="st-wh-form-row"><span class="st-wh-form-label">温度</span><input type="number" class="st-wh-input" id="st-wh-api-temp" style="width:90px;" value="0.3" step="0.1" min="0" max="2" /></div>
                          <div id="st-wh-api-model-list"></div>
                          <div class="st-wh-form-row">
                            <button type="button" class="st-wh-submit-btn" id="st-wh-api-save" style="flex:1;">保存配置</button>
                            <button type="button" class="st-wh-back-btn" id="st-wh-api-test">测试连接</button>
                          </div>
                          <div class="st-wh-hint">支持标准 OpenAI 格式（{base}/chat/completions）。地址末尾带不带 /v1 都能自动处理。密钥只保存在本机浏览器。</div>
                        </div>
                      </div>
                        </div>
                      </details>

                      <div class="st-wh-sec-label" id="st-wh-dev-sec" style="display:none;">🔧 作者模式</div>
                      <div class="st-wh-card" id="st-wh-dev-box" style="display:none;">
                        <div class="st-wh-hint">测试专用，玩家看不到。连点下方版本号 5 下可关闭。</div>
                        <div class="st-wh-form-row" style="margin-top:8px;flex-wrap:wrap;gap:6px;">
                          <button type="button" class="st-wh-back-btn" id="st-wh-dev-coins">加 10000 星币</button>
                          <button type="button" class="st-wh-back-btn" id="st-wh-dev-heal">状态回满</button>
                          <button type="button" class="st-wh-back-btn" id="st-wh-dev-off" style="background:var(--wh-pink);">关闭作者模式</button>
                        </div>
                      </div>
                      <div class="st-wh-sec-label">⚙️ 入口显示</div>
                      <div class="st-wh-settings-row">
                        <label class="st-wh-switch-label"><input type="checkbox" id="st-wh-chk-native" checked /><span>显示底部「🧭 快穿面板」按钮</span></label>
                        <label class="st-wh-switch-label"><input type="checkbox" id="st-wh-chk-ball" checked /><span>显示屏幕「🧭 快穿」悬浮球</span></label>
                        <label class="st-wh-switch-label"><input type="checkbox" id="st-wh-chk-chatonly" checked /><span>只在聊天界面显示悬浮球</span></label>
                      </div>
                      <div class="st-wh-sec-label">📦 数据</div>
                      <div class="st-wh-card">
                        <div class="st-wh-form-row">
                          <button type="button" class="st-wh-back-btn" id="st-wh-data-export">导出存档</button>
                          <button type="button" class="st-wh-back-btn" id="st-wh-data-import-btn">导入存档</button>
                          <input type="file" id="st-wh-data-import" accept="application/json" style="display:none;" />
                          <button type="button" class="st-wh-back-btn" id="st-wh-data-reset" style="background:var(--wh-pink);">清空重置</button>
                        </div>
                        <div class="st-wh-hint" style="margin-top:8px;">面板数据保存在当前浏览器。清空会重置星币、任务、行囊与通关档案（API 配置保留）。</div>
                      </div>
                      <div class="st-wh-hint" id="st-wh-dev-trigger" style="text-align:center;margin-top:12px;color:var(--wh-brown-mid);cursor:pointer;user-select:none;">v${VER}</div>
                    </div>

                    <!-- 局内论坛 -->
                    <div class="st-wh-pane" id="st-wh-pane-forum">
                      <div class="st-wh-page-header">
                        <span class="st-wh-page-title"><span class="st-wh-ico">✦</span> 局内论坛</span>
                        <span class="st-wh-title-count" id="st-wh-forum-buzz">热度 0</span>
                      </div>
                      <div class="st-wh-forum-tools">
                        <button type="button" class="st-wh-mini-btn" id="st-wh-forum-refresh">↻ 刷新版面</button>
                        <button type="button" class="st-wh-mini-btn" id="st-wh-forum-new">＋ 发帖</button>
                      </div>
                      <div id="st-wh-forum-newbox" style="display:none;margin-bottom:9px;">
                        <input id="st-wh-forum-newtitle" placeholder="标题" style="width:100%;font-size:12px;padding:5px 7px;font-family:inherit;border:1px solid var(--wh-border);border-radius:4px;background:var(--wh-edge);color:var(--wh-ink);margin-bottom:5px;">
                        <textarea id="st-wh-forum-newbody" rows="3" placeholder="说什么…" style="width:100%;font-size:12px;padding:5px 7px;font-family:inherit;border:1px solid var(--wh-border);border-radius:4px;background:var(--wh-edge);color:var(--wh-ink);resize:vertical;"></textarea>
                        <div id="st-wh-forum-atbar" class="st-wh-atbar"></div>
                        <div style="display:flex;gap:6px;margin-top:5px;">
                          <button type="button" class="st-wh-mini-btn" id="st-wh-forum-send">发布</button>
                          <button type="button" class="st-wh-mini-btn gray" id="st-wh-forum-cancel">取消</button>
                        </div>
                      </div>
                      <div id="st-wh-forum-list"></div>
                    </div>

                  </div>
                </div>
              </div>
            `;
            hostDoc.body.appendChild(modal);
            bindModalEvents(modal);
            try { installPageNav(modal); } catch (e) { console.warn('[万界快穿面板] 翻页按钮初始化失败', e); }
            renderAllViews();
            return modal;
          }

          // ============================================================
          // 9. 渲染
          // ============================================================
          // 快穿局名册（暂为空壳，等填数据）
          const ROSTER_DEFAULT = [
            { id: '007', name: '老周', title: '保险丝', coins: 38600, cleared: 11 },
            { id: '012', name: '夜班宿主', title: '通宵冠军', coins: 34000, cleared: 9 },
            { id: '019', name: '苗疆小周', title: '养蛊的', coins: 30000, cleared: 7 },
            { id: '033', name: '老秤', title: '算得精', coins: 26500, cleared: 6 },
            { id: '028', name: '陈九', title: '老油条', coins: 23500, cleared: 8 },
            { id: '031', name: '小满', title: '新人王', coins: 22500, cleared: 3 },
            { id: '023', name: '二百三', title: '血亏王', coins: 21500, cleared: 6 },
            { id: '017', name: '铁皮', title: '硬骨头', coins: 20600, cleared: 5 },
            { id: '037', name: '蜉蝣', title: '短命鬼', coins: 19700, cleared: 5 },
            { id: '044', name: '半糖', title: '嘴甜心苦', coins: 18800, cleared: 4 },
            { id: '042', name: '不说话的林', title: '闷葫芦', coins: 18000, cleared: 4 },
            { id: '051', name: '熄灯', title: '夜里才活', coins: 17200, cleared: 4 },
            { id: '021', name: '迟到大王', title: '永远差一步', coins: 16400, cleared: 3 },
            { id: '063', name: '阿岚', title: '记仇的', coins: 15700, cleared: 3 },
            { id: '055', name: '糖三角', title: '嘴甜的', coins: 15000, cleared: 3 },
            { id: '011', name: '半仙', title: '掐指一算', coins: 14350, cleared: 2 },
            { id: '058', name: '锅贴', title: '吃货', coins: 13700, cleared: 2 },
            { id: '066', name: '老K', title: '赌徒', coins: 13100, cleared: 2 },
            { id: '038', name: '纸鹤', title: '传话的', coins: 12500, cleared: 3 },
            { id: '002', name: '沉默的羊', title: '老好人', coins: 11900, cleared: 2 },
            { id: '071', name: '哑巴', title: '不说话的', coins: 11350, cleared: 1 },
            { id: '005', name: '三分钟', title: '一阵风', coins: 10800, cleared: 1 },
            { id: '078', name: '阿蛮', title: '愣头青', coins: 10300, cleared: 1 },
            { id: '026', name: '小蜡烛', title: '烧自己', coins: 9800, cleared: 2 },
            { id: '014', name: '陶罐', title: '装傻的', coins: 9350, cleared: 1 },
            { id: '084', name: '旧伞', title: '挡过雨', coins: 8900, cleared: 1 },
            { id: '096', name: '末班车', title: '收尾的', coins: 8500, cleared: 1 },
            { id: '089', name: '失联者', title: '注销中', coins: 8100, cleared: 1 }
          ];

          // 名册存在 appState.roster 里，方便论坛刷新时实时加减
          function rosterState() {
            if (!Array.isArray(appState.roster) || !appState.roster.length) {
              appState.roster = JSON.parse(JSON.stringify(ROSTER_DEFAULT));
            }
            return appState.roster;
          }

          function rankRows() {
            const rows = rosterState().map(function (s) {
              return { id: s.id, name: s.name, title: s.title || '', coins: Number(s.coins) || 0, me: false };
            });
            rows.sort(function (a, b) { return b.coins - a.coins; });
            return rows;
          }

          function myRow() {
            const p = appState.player || {};
            const nm = (p.name && String(p.name).trim()) || getNames().user || '我';
            return { id: '我', name: nm, title: '跨界领主', coins: coinsNum(p.coins), me: true };
          }

          // 上榜门槛：星币不低于在册最后一名的才算进榜，否则老老实实未上榜
          function myStanding() {
            const rows = rankRows();
            const mine = myRow();
            const total = rows.length;
            if (total && mine.coins >= rows[total - 1].coins) {
              const ahead = rows.filter(function (r) { return r.coins > mine.coins; }).length;
              return { listed: true, rank: ahead + 1, total: total, mine: mine, gap: 0 };
            }
            const lowest = total ? rows[total - 1].coins : 0;
            return { listed: false, rank: 0, total: total, mine: mine, gap: Math.max(0, lowest - mine.coins) };
          }

          function currentRank() {
            const s = myStanding();
            return s.listed ? s.rank : null;
          }

          function renderRankBox() {
            const box = hostDoc.getElementById('st-wh-rank-box');
            const btnNum = hostDoc.getElementById('st-wh-home-rank');
            const st = myStanding();
            if (btnNum) btnNum.textContent = st.listed ? String(st.rank) : '未上榜';
            if (!box) return;
            box.classList.toggle('open', !!appState.ui.rankOpen);
            if (!box.classList.contains('open')) return;

            const rows = rankRows();
            const MEDAL = ['壹', '贰', '叁'];
            const view = rows.slice(0, 20);
            if (st.listed && st.rank > 20) view.push({ gap: true }, st.mine);

            const note = st.listed
              ? '按星币结算，共 ' + st.total + ' 位在册宿主，你在第 ' + st.rank + ' 位。'
              : '按星币结算，共 ' + st.total + ' 位在册宿主。你手上 ' + st.mine.coins + ' 星币，还差 ' + st.gap + ' 才能挤进榜尾。';

            const lineOf = function (r) {
              const real = r.me ? (st.listed ? st.rank : 0) : (rows.indexOf(r) + 1);
              const head = real && real <= 3
                ? '<span class="st-wh-medal m' + real + '">' + MEDAL[real - 1] + '</span>'
                : '<span class="st-wh-rank-no">' + (real || '—') + '</span>';
              return '<div class="st-wh-rank-row' + (r.me ? ' me' : '') + '">' + head +
                '<span class="st-wh-rank-id">' + esc(r.id) + '</span>' +
                '<span class="st-wh-rank-name">' + esc(r.name) + (r.me ? '（我）' : '') +
                '<span class="st-wh-rank-title">' + esc(r.title || '') + '</span></span>' +
                '<span class="st-wh-rank-coin">' + r.coins + '</span>' +
                '</div>';
            };

            let html = '<div class="st-wh-rank-note">' + note + '</div>' + view.map(function (r) {
              if (r.gap) return '<div class="st-wh-rank-gap">⋯ 榜上只放到第 20 位 ⋯</div>';
              return lineOf(r);
            }).join('');

            if (!st.listed) {
              if (rows.length > 20) html += '<div class="st-wh-rank-gap">⋯ 后面 ' + (rows.length - 20) + ' 位在册 ⋯</div>';
              html += '<div class="st-wh-rank-unlisted">未上榜</div>' + lineOf(st.mine);
            }
            box.innerHTML = html;
          }

          // 论坛刷新时副 API 顺带返回的名册变动，落地后重排
          function applyRosterShifts(shifts) {
            if (!Array.isArray(shifts) || !shifts.length) return;
            const roster = rosterState();
            let moved = '';
            const before = currentRank();
            shifts.forEach(function (s) {
              if (!s || !s.id) return;
              const t = roster.filter(function (x) { return String(x.id) === String(s.id); })[0];
              if (!t) return;
              const dlt = parseInt(s.delta, 10);
              if (!dlt) return;
              t.coins = Math.max(0, (Number(t.coins) || 0) + dlt);
              if (!moved && dlt > 0) moved = '「' + t.id + ' ' + t.name + '」' + (dlt > 0 ? '赚了 ' : '赔了 ') + Math.abs(dlt) + (s.why ? '（' + s.why + '）' : '');
            });
            const after = currentRank();
            saveState();
            renderRankBox();
            if (before && after && after < before) showToast('你超过了别人，现在第 ' + after + ' 名');
            else if (moved) showToast('名册变动：' + moved);
          }

          function updateCompassPreview() {
            const previewEl = hostDoc.getElementById('st-wh-compass-preview');
            const customInput = hostDoc.getElementById('st-wh-custom-world-input');
            const relInput = hostDoc.getElementById('st-wh-custom-relation');
            const placeInput = hostDoc.getElementById('st-wh-custom-placement');
            const genreInput = hostDoc.getElementById('st-wh-custom-genre');
            if (!previewEl) return;
            const customVal = customInput ? customInput.value.trim() : '';
            const relVal = relInput ? relInput.value.trim() : '';
            const placeVal = placeInput ? placeInput.value.trim() : '';
            const genreVal = genreInput ? genreInput.value.trim() : '';
            const relation = relVal || selectedCompass.relation;
            const placement = placeVal || selectedCompass.placement;
            const genre = genreVal || selectedCompass.genre;
            const tail = '\n[原作类型说明]: 这一项指的是原世界那本原作的作品类型，只决定叙事腔调、桥段密度和人物关系底色，不决定玩家自己的感情走向；选了就照着那类文的味道写，不要自己加料换味';
            let cmd = '[开启副本]\n[世界]: ' + (customVal ? '自定义世界' : selectedCompass.world) +
              '\n[记忆模式]: ' + selectedCompass.mode +
              '\n[宿命关系]: ' + relation +
              '\n[落点]: ' + placement +
              '\n[原作类型]: ' + genre;
            if (customVal) cmd += '\n[自定义设定]: ' + customVal;
            if (genre === '同人') cmd += '\n[同人补充]: 这本原作是同人二创，沿用已有作品的世界观、人物与关系网，不自造体系；玩家在自定义框写明了哪部作品就照那部写，没写明就挑一个气质最接近的原作来写，不要含糊其辞';
            previewEl.value = cmd + tail;
          }

          // 换副本 / 结算回家 / 罗盤解锁：三种「离开这个副本」都走同一套清场，
          // 免得三处清理清单各不相同（曾经回家漏清委托池和限时货）
          // ==== 按世界分档 ====
          // 一个人在不同世界有不同的名字、身份、人物册、场景、进度。这些不是「清掉」就算完，
          // 清掉之后回主世界就什么都不知道了，主世界的名字和身份也跟着丢。
          // 所以每离开一个世界，就把那一份存起来；进哪个世界，就把哪个世界那份取回来。
          // 星币和行囊不在这里面：那是跨世界带着走的钱和东西。
          const WORLD_FIELDS = ['mode', 'relation', 'status', 'scene', 'npcs',
            'userMask', 'charMask', 'userMaskTitle', 'charMaskTitle',
            'npcList', 'lore', 'subs', 'pool', 'sale', 'limitedItems', 'qseq',
            'mainQuestTitle', 'mainQuestProgress', 'mainQuestDesc',
            'mainQuestReward', 'mainQuestRewarded', 'desire', 'desirePct', 'desireDone', 'desireWhy', 'desireAt', 'desireBy', 'date',
            'hp', 'sp', 'cond', 'inst'];

          // 该把状态存进哪个世界的桶里。这个判断绝不能靠 '__home' 兜底——
          // 一旦世界名没抽到就用 '__home' 接，副本里的人就被存进主世界那一档，
          // 副本男主会顶着主世界的身份一直挂着。当前在哪个世界，是进去那一刻记下的。
          // 世界名是模型写的自由文本，同一个世界这轮叫「A」、下轮叫「A·B」是常事。
          // 桶键按原字存，就会变成两个世界：回这个副本时读不到自己那一档（概述空），
          // 或者读到另一档去。这里统一归一化后再找桶。
          function nwKey(x) {
            return String(x || '').replace(/[\s·・\-—_－（）()【】\[\]：:，,。.、!！?？"“”'']/g, '');
          }
          // 每个世界一个固定编号（w1、w2…），世界名只是给人看的标签。
          // 名字是模型写的自由文本，这轮叫「A」下轮叫「A·B」很正常；编号不会变。
          // 三本账（概述、分档、付费内情）都用这个编号当键，改名字不会丢档，也不会串到别的世界。
          function worldIdOf(name, create) {
            const raw = String(name || '').trim();
            if (!raw) return '';
            const idx = (appState.worldIndex && typeof appState.worldIndex === 'object') ? appState.worldIndex : (appState.worldIndex = {});
            if (raw === '__home') return '__home';
            for (const k in idx) if (String(idx[k]) === raw) return k;
            const k2 = nwKey(raw);
            if (!k2) return '';
            for (const k in idx) if (nwKey(idx[k]) === k2) return k;
            for (const k in idx) {
              const a = nwKey(idx[k]);
              if (!a) continue;
              if (k2.indexOf(a) === 0 && k2.length - a.length <= 6) return k;
              if (a.indexOf(k2) === 0 && a.length - k2.length <= 6) return k;
            }
            if (!create) return '';
            let n = 1;
            while (idx['w' + n]) n++;
            const id = 'w' + n;
            idx[id] = raw;
            return id;
          }

          // 老档的三本账是按世界名当键存的，这里一次性搬到编号上。
          function normalizeWorldIndex(st) {
            try {
              if (!st.worldIndex || typeof st.worldIndex !== 'object') st.worldIndex = {};
              const idx = st.worldIndex;
              const byName = function (nm) {
                const raw = String(nm || '').trim();
                if (!raw) return '';
                if (raw === '__home') return '__home';
                for (const k in idx) if (String(idx[k]) === raw) return k;
                const k2 = nwKey(raw);
                for (const k in idx) if (nwKey(idx[k]) === k2) return k;
                let n = 1;
                while (idx['w' + n]) n++;
                idx['w' + n] = raw;
                return 'w' + n;
              };
              ['loreAt', 'worldAt', 'affinityPaidAt'].forEach(function (bk) {
                const box = st[bk];
                if (!box || typeof box !== 'object') return;
                const out = {};
                Object.keys(box).forEach(function (k) {
                  const id = byName(k) || k;
                  out[id] = box[k];
                });
                st[bk] = out;
              });
              return true;
            } catch (e) { return false; }
          }

          function findWorldKey(name) {
            const raw = String(name || '').trim();
            if (!raw) return '';
            const pools = [appState.loreAt || {}, appState.worldAt || {}];
            for (let i = 0; i < pools.length; i++) if (pools[i][raw]) return raw;
            const k = nwKey(raw);
            if (!k) return raw;
            for (let i = 0; i < pools.length; i++) {
              const ks = Object.keys(pools[i]);
              for (let j = 0; j < ks.length; j++) if (nwKey(ks[j]) === k) return ks[j];
            }
            // 一方是另一方的前半截（加了个后缀），认作同一个世界
            for (let i = 0; i < pools.length; i++) {
              const ks = Object.keys(pools[i]);
              for (let j = 0; j < ks.length; j++) {
                const a = nwKey(ks[j]);
                if (!a || !k) continue;
                if (k.indexOf(a) === 0 && k.length - a.length <= 6) return ks[j];
                if (a.indexOf(k) === 0 && a.length - k.length <= 6) return ks[j];
              }
            }
            return raw;
          }

          function worldBucket(fallback) {
            const w = String(findWorldKey(fallback) || '').trim();
            if (w) return w;
            const p = appState.player;
            if (p && zoneMode() === 'inst') return String(zoneWorld() || p.world || '__inst');
            return String(appState.homeWorld || '__home');
          }

          function saveWorldSlice(w) {
            try {
              const key = String(worldIdOf(w, true) || '__home');
              if (!key) return false;
              const p = appState.player;
              // 付费好感是「我知道这个人的内情」，换世界就作废：同名的人在另一个世界是另一个人。
              // 但回家要还回来，所以按世界分账存，不是清掉。
              try {
                if (!appState.affinityPaidAt || typeof appState.affinityPaidAt !== 'object') appState.affinityPaidAt = {};
                appState.affinityPaidAt[key] = JSON.parse(JSON.stringify(appState.affinityPaid || {}));
              } catch (e) {}
              const bk = appState.worldAt && typeof appState.worldAt === 'object'
                ? appState.worldAt : (appState.worldAt = {});
              const o = {};
              WORLD_FIELDS.forEach(function (k) { o[k] = p[k]; });
              bk[key] = JSON.stringify(o);
              return true;
            } catch (e) { return false; }
          }

          function loadWorldSlice(w) {
            try {
              const key = String(worldIdOf(w, false) || (String(w || '') === '__home' ? '__home' : ''));
              if (!key) return false;
              const bk = appState.worldAt;
              if (!bk || typeof bk !== 'object') return false;
              const raw = bk[key];
              if (!raw) return false;
              const o = JSON.parse(raw);
              if (!o) return false;
              const p = appState.player;
              WORLD_FIELDS.forEach(function (k) { if (o[k] !== undefined) p[k] = o[k]; });
              // 旧版本把主世界那份「世界概述」误存进了副本分档（会看到「判定在副本、
              // 概述写着主世界的城市」）。两个世界的概述一字不差，就是串了：
              // 清掉，等这个副本这一轮重新抽到再填，别拿错的当真的用。
              try {
                if (String(w || '') !== '__home' && key !== '__home' && p.lore && typeof p.lore === 'object') {
                  const homeRaw = (appState.worldAt && appState.worldAt['__home']) || '';
                  const homeLore = homeRaw ? (JSON.parse(homeRaw) || {}).lore : null;
                  const a = String((p.lore || {}).world || '').trim();
                  const b = String((homeLore || {}).world || '').trim();
                  if (a && b && a === b) {
                    console.warn('[万界快穿面板] 这个副本分档里的世界概述和主世界一模一样，是旧版本串进去的，已清空等重抽');
                    p.lore = {};
                  }
                }
              } catch (e) {}
              // 回到这个世界，这个世界的付费账也一并装回来；别的世界的账留在分档里，不许混进来
              try {
                const paidAt = appState.affinityPaidAt || {};
                appState.affinityPaid = JSON.parse(JSON.stringify(paidAt[key] || {}));
              } catch (e) {}
              return true;
            } catch (e) { return false; }
          }

          function clearInstanceData(p, opts) {
            opts = opts || {};
            (Array.isArray(p.subs) ? p.subs : []).forEach(function (s) {
              if (s && s.tag) { try { uninjectQuestRisk(s.tag); } catch (e) {} }
            });
            p.subs = [];
            p.pool = [];
            p.sale = [];
            p.qseq = 0;
            // 换世界就是换一批人：上个世界的名字、身份、脾性一概不留，新副本重新认人
            p.npcList = [];
            // 好感显示值按名字缓存，跨副本不清的话，新世界里同名的另一个人会先显示上一个世界的
            // 好感数，直到本轮结算把它覆盖掉。册子清了，这份缓存也得跟着清。
            try { appState.affinityShown = {}; } catch (e) {}
            // 世界概述不清空：按世界名分档存着，回到哪个世界就显示哪个，
            // 否则首页永远是「未建立」，玩家看不出自己现在人在哪。
            try {
              const _bk = appState.loreAt || {};
              const _wn = String(opts.toWorld || '').trim();
              // 关键：新开的副本没有自己的分档，以前这里会 fallback 到 '__home'，
              // 于是主世界那份「世界／病灶／走向」被原样搬进新副本，再每轮喂给主模型。
              // 现在没有分档就是空的，等这一轮抽取自己写。
              const _lk = (_wn && _wn !== '__home') ? String(worldIdOf(_wn, false) || '') : '__home';
              p.lore = (_lk && _bk[_lk]) ? _bk[_lk] : {};
            } catch (e) { p.lore = {}; }
            p.limitedItems = [];
            // 场景与马甲属于上一个世界的残留：不清就会在新副本第一轮继续显示上个世界的地点、
            // 上个世界的名字，模型读到还以为自己还在那边。清了之后等本轮抽取写入。
            p.scene = '';
            p.npcs = '无';
            p.userMask = '';
            p.charMask = '';
            p.userMaskTitle = '';
            p.charMaskTitle = '';
            p.mainQuestProgress = '0';
            p.mainQuestReward = '0/100';
            p.mainQuestRewarded = false;
            p.hp = '100';
            p.sp = '100';
            p.cond = '正常';
            p.date = '';
            // 一律存空，不存「未明 / 暂无主线」：占位值一旦落进档案，就会被当成真数据喂回给模型，
            // 模型照抄占位值，这个字段从此再也填不上。显示层自己有兜底。
            p.desire = '';
            p.desirePct = '';
            p.desireDone = '';
            p.desireWhy = '';
            p.desireAt = -1;
            p.desireBy = '';
            if (opts.resetQuestText) {
              p.mainQuestTitle = '';
              p.mainQuestDesc = '';
            }
            appState.choices = [];
            try { uninjectLore(); } catch (e) {}
          }

          // 是否在副本里：只看状态位，不猜世界名。自定义副本 001 自己起的名，名字匹配锁不住
          function inInstance() {
            if (!appState.flags || !appState.flags.bound) return false;
            // 只认 zone：状态位 + 副本名都成立才算在副本里。
            const z = ensureZone();
            return z.mode === 'inst' && !!String(z.world || '').trim();
          }

          // ============================================================
          // 手动修正：把「面板说了算的字段」摊开给玩家改
          // ------------------------------------------------------------
          // 原则：改一次 = 写一次 + 锁一次。锁住的字段，副 API 抽回来的值一律丢弃；
          // 点「全部解锁」才重新交给正文。这样「模型判错了」不再是死局。
          // ============================================================
          function syncFixBox() {
            try {
              const box = hostDoc.getElementById('st-wh-fix-inst');
              if (!box) return;
              const p = appState.player;
              const z = ensureZone();
              const setV = function (id, v) {
                const el = hostDoc.getElementById(id);
                if (!el) return;
                if (hostDoc.activeElement === el) return;   // 正在输入就不抢
                el.value = (v === undefined || v === null) ? '' : String(v);
              };
              box.checked = (z.mode === 'inst');
              setV('st-wh-fix-world', z.world || '');
              setV('st-wh-fix-place', p.place || '');
              setV('st-wh-fix-scene', p.scene || '');
              setV('st-wh-fix-date', p.date || '');
              setV('st-wh-fix-umask', [p.userMask || '', p.userMaskTitle || ''].filter(Boolean).join(' · '));
              setV('st-wh-fix-quest', p.mainQuestTitle || '');
              setV('st-wh-fix-progress', parseInt(p.mainQuestProgress, 10) || 0);
              setV('st-wh-fix-hp', parseInt(p.hp, 10) || 0);
              setV('st-wh-fix-sp', parseInt(p.sp, 10) || 0);
              const tip = hostDoc.getElementById('st-wh-fix-tip');
              if (tip) {
                const bits = [];
                const pinned = Object.keys(appState.pins || {});
                if (pinned.length) bits.push('已锁：' + pinned.join('、'));
                const mm = p._worldMismatch;
                if (mm && mm.api && zoneMode() === 'inst') {
                  bits.push('⚠ 抽取器这一轮把世界写成了「' + mm.api + '」，跟当前副本「' + mm.cur + '」对不上，没采信。');
                }
                const st = ensureSyncState();
                if (st.orphan) bits.push('⚠ 面板数据对不上任何一楼（多半是删楼/换档留下的），建议点「按当前正文重建」。');
                bits.push('当前判定：' + (zoneMode() === 'inst' ? ('在副本《' + zoneWorld() + '》') : '主世界'));
                tip.textContent = bits.join('　');
              }
            } catch (e) {}
          }

          // 按当前正文整份重建：清掉这一档推出来的所有剧情数据，游标归零，重读最近几楼。
          // 玩家买了什么、还剩多少钱、头像、主题、API 配置、副本判定，都不动。
          function rebuildPanelFromChat() {
            const okc = hostWin.confirm
              ? hostWin.confirm('按当前正文重建面板？\n\n会清空这一档的人物册、支线、世界概述、时间、主线进度，然后重读最近几楼正文重新抽一遍。\n星币、行囊、头像、主题、副 API 配置、在不在副本里，都保留。')
              : true;
            if (!okc) return false;
            const p = appState.player;
            const keep = { coins: p.coins, bag: p.bag, avatar: p.avatar, sys: p.sys, mode: p.mode, relation: p.relation };
            // 先把「推出来的剧情账」整份清掉
            ['scene', 'place', 'npcs', 'userMask', 'charMask', 'userMaskTitle', 'charMaskTitle',
              'mainQuestTitle', 'mainQuestDesc', 'desire', 'desirePct', 'desireDone', 'desireWhy', 'date', 'lore'].forEach(function (k) { p[k] = ''; });
            p.mainQuestProgress = '0';
            p.mainQuestReward = '0/100';
            p.mainQuestRewarded = false;
            p.npcList = [];
            p.subs = [];
            p.sale = [];
            p.pool = [];
            p.hp = '100';
            p.sp = '100';
            p.cond = '正常';
            p._worldMismatch = null;
            p._idLocked = false;
            if (keep.coins !== undefined) p.coins = keep.coins;
            if (keep.bag) p.bag = keep.bag;
            appState.affinityPaid = {};
            appState.affinityShown = {};
            appState.loreAt = {};
            appState.worldAt = {};
            appState._lockedMask = {};
            appState.choices = [];
            appState.pins = {};
            const s = ensureSyncState();
            s.lastIdx = -1;
            s.seen = [];
            s.floorSnap = {};
            s._snapSig = '';
            s.beforeSnap = {};
            s.verCache = {};
            s.verOrder = [];
            s.floorSig = {};
            s.fails = 0;
            s.failFrom = -1;
            s.orphan = false;
            s._snapFloor = -1;
            s.lastCount = 0;
            ensureZone();
            saveState();
            try { renderAllViews(); } catch (e) {}
            showToast('🧹 已清空推出来的数据，正在按当前正文重读…');
            try { autoSync({ manual: true, force: 8 }); } catch (e) {}
            return true;
          }

          // 渲染首页可展开的“通关纪念册”
          // v0.5.0 体检：查面板自己这一侧（副 API / 同步 / 正文纯净），不再去找正文里的数据块
          function runDiagnostics() {
            const out = hostDoc.getElementById('st-wh-check-out');
            if (!out) return;
            const rows = [];
            const ok = function (t) { rows.push('<div style="color:var(--wh-ink);">✔ ' + t + '</div>'); };
            const bad = function (t) { rows.push('<div style="color:var(--wh-red-deep);">✘ ' + t + '</div>'); };
            const warn = function (t) { rows.push('<div style="color:var(--wh-text2);">· ' + t + '</div>'); };

            try {
              const cfg = getActiveApi();
              if (cfg && cfg.base && cfg.key && cfg.model) ok('副 API 已配置：' + cfg.model);
              else bad('副 API 没配全——面板不会自动更新（设置页填一套）');
            } catch (e) {}

            try {
              const s = ensureSyncState();
              if (s.lastOkAt) ok('上次同步成功：' + new Date(s.lastOkAt).toLocaleString());
              else warn('还没成功同步过一次');
              if (Number(s.fails) > 0) bad('连续失败 ' + s.fails + ' 次，面板停在旧数据（点顶部提示条重试）');
              else ok('没有同步失败');
            } catch (e) {}

            try {
              const all = chatSegments();
              const s = ensureSyncState();
              const src = chatSegments._src || 'none';
              const lastIdx = all.length ? all[all.length - 1].idx : -1;
              if (!all.length) {
                bad('一条正文都没读到（来源 ' + src + '）——面板不会更新，问题就在这里');
              } else {
                warn('读到正文 ' + all.length + ' 条 · 来源 ' + src + ' · 游标停在第 ' + s.lastIdx + ' 楼 · 最后一条在第 ' + lastIdx + ' 楼');
                if (Number(s.lastIdx) >= lastIdx) warn('游标已到末尾，所以判成“没有新正文”；你要是刚聊过新内容，说明游标被推错了');
              }
            } catch (e) {}

            try {
              const got = collectNewSegments();
              if (!got.segs.length) ok('没有待同步的新正文');
              else warn('有 ' + got.segs.length + ' 段还没抽，下一轮会自动补');
            } catch (e) {}

            try {
              const all2 = chatSegments();
              const last = all2.length ? String(all2[all2.length - 1].text || '') : '';
              if (!last) warn('读不到正文，正文是否干净判断不了');
              else if (/<wh_panel>|\[WH_PANEL\]|CHOICE\s*[|｜]|^\s*(STATE|MAIN|SUB|CAST|BAG|SYS|CLEAR|VIT|TIME|LORE|IDENT|DESIRE|SALE)\|/im.test(last)) {
                bad('最后一条回复里混进了数据块或选项行，去世界书里把禁止写死');
              } else ok('正文干净，没有数据块');
            } catch (e) {}

            try {
              const ctx = getSTContext();
              const hasNative = !!(ctx && ctx.eventSource && typeof ctx.eventSource.on === 'function');
              const hasTH = typeof hostWin.eventOn === 'function';
              if (hasNative || hasTH) ok('事件总线可用' + (hasNative ? '（原生）' : '') + (hasTH ? '（酒馆助手）' : ''));
              else bad('没拿到事件总线，自动同步不会触发');
            } catch (e) {}

            try {
              const p = appState.player;
              const z = ensureZone();
              warn('在副本中=' + (zoneMode() === 'inst') + '（' + (zoneWorld() || '—') + '） · 通关档案 ' + ((p.cleared || []).length) + ' 条 · 人物册 ' + ((p.npcList || []).length) + ' 人');
              warn('副本判定来源：' + z.by + (z.since >= 0 ? (' · 定在第 ' + z.since + ' 楼') : ' · 老存档迁移') +
                (zoneMode() === 'inst' ? '（这一楼被删，判定会自动撤销）' : ''));
              const pinned = Object.keys(appState.pins || {});
              if (pinned.length) warn('手动锁住的字段：' + pinned.join('、'));
              const _sn = ensureSyncState();
              if (_sn.orphan) bad('面板数据对不上任何一楼——多半删过楼，去设置页点「按当前正文重建」');
              else if (_sn._snapSig) ok('面板状态锚在一段还在的正文上（第 ' + _sn._snapFloor + ' 楼）');
              if (p._worldMismatch && p._worldMismatch.api) {
                warn('抽取器这轮把世界写成了「' + p._worldMismatch.api + '」，与当前副本「' + p._worldMismatch.cur + '」不一致，已按地点处理（不再清场）');
              }
            } catch (e) {}

            // 漏没漏，一眼要看得出来：总共几层、游标停在哪、还差几楼没同步。
            // 0 就是跟上了；大于 0 说明副 API 卡过，下一轮会自动补，但得让你看见。
            try {
              const st = ensureSyncState();
              const all = chatSegments();
              const vis = all.length;
              const cursor = Number(st.lastIdx);
              const lastIdx = vis ? all[vis - 1].idx : -1;
              let backlog = 0;
              if (vis) {
                all.forEach(function (m) { if (m.idx > cursor) backlog += 1; });
              }
              let line = '本次可见 ' + vis + ' 层 · 游标停在第 ' + (isNaN(cursor) ? -1 : cursor) + ' 层';
              if (vis && lastIdx >= 0) line += ' · 最后一层在第 ' + lastIdx + ' 层';
              if (backlog > 0) line += ' · 积压 ' + backlog + ' 层未同步';
              else line += ' · 没有积压';
              // 明显少于正常轮次，说明被摘要插件收过楼，不是坏了
              if (vis > 0 && vis <= 4) line += '（更早的楼层已被隐藏或摘要收走）';
              warn(line);
            } catch (e) {}

            // 上次失败到底是哪一类，不用再靠猜
            try {
              const st = ensureSyncState();
              if (st.lastErr && st.lastErr.label) {
                const mins = Math.max(0, Math.round((Date.now() - Number(st.lastErr.at || 0)) / 60000));
                warn('上次失败：' + st.lastErr.label + '（' + st.lastErr.code + '）· ' + mins + ' 分钟前 · ' + (st.lastErr.hint || ''));
              }
            } catch (e) {}

            // 面板数据到底有没有长出来：光看「同步成功」没用，得看它抽回了什么
            try {
              const p = appState.player;
              const nm = (p.npcList || []).map(function (x) { return String((x && x.name) || ''); }).filter(Boolean);
              if (nm.length) warn('人物册里是：' + nm.join('、'));
              else bad('人物册是空的，正文里没抽出任何人物');
              const _log = (appState.sync && Array.isArray(appState.sync.log)) ? appState.sync.log : [];
              if (_log.length) {
                const _last = _log[_log.length - 1];
                const _tm = (function (ts) {
                  try {
                    const d = new Date(ts);
                    const z = function (n) { return (n < 10 ? '0' : '') + n; };
                    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
                  } catch (e) { return '?'; }
                })(_last.at);
                warn('最近一次尝试：' + _tm + ' · 读到 ' + (_last.read || 0) + ' 段 · 送去 ' + (_last.took || 0) + ' 段 · ' + (_last.res || ''));
                if (_last.head) warn('送去的内容开头：' + _last.head + '…');
                const _bad = _log.filter(function (x) { return String(x.res || '').indexOf('失败') === 0; });
                if (_bad.length >= 3) bad('连续 ' + _bad.length + ' 次失败，副 API 那边有问题，点开设置看看模型名对不对');
              } else {
                warn('还没试过同步 · 已记录正文指纹 ' + ((appState.sync && appState.sync.seen) || []).length + ' 条');
              }
              const lw = p.lore && p.lore.world ? String(p.lore.world).trim() : '';
              if (lw) ok('世界概述已建立：' + lw.slice(0, 24));
              else bad('世界概述还没建立（抽取器没回 lore，或回空了）');
              const cc = getCharCardBrief();
              if (cc) ok('角色卡读到了（' + cc.length + ' 字），抽取器有世界底子');
              else bad('没读到角色卡，抽取器只能凭正文瞎猜世界，概述和人物都容易漏');
            } catch (e) {}

            out.innerHTML = rows.join('') +
              '<div style="margin-top:6px;color:var(--wh-text-sub);">体检只看面板这一侧，剧情对不对不归它管。</div>';
          }

          function renderClearedAlbum() {
            const albumBox = hostDoc.getElementById('st-wh-album-box');
            const toggleBtn = hostDoc.getElementById('st-wh-btn-album-toggle');
            if (!albumBox || !toggleBtn) return;
            const cl = Array.isArray(appState.player.cleared) ? appState.player.cleared : [];
            const isOpen = !!appState.ui.albumOpen;
            albumBox.classList.toggle('open', isOpen);
            toggleBtn.textContent = isOpen ? '收起通关纪念册' : ('展开通关纪念册（' + cl.length + '）');

            if (!isOpen) return;
            if (!cl.length) {
              albumBox.innerHTML = '<div class="st-wh-seal-empty">' +
                '<div class="st-wh-seal r-none"><span>空</span><i>待印</i></div>' +
                '<div style="flex:1;color:var(--wh-text);font-size:12px;line-height:1.7;">册页还是白的。<br>每完成一个副本的正式结算，001 就会在这里盖一枚评级印章，称号和结局评语一并拓印。</div>' +
                '</div>';
              return;
            }

            albumBox.innerHTML = '<div class="st-wh-seal-count">历代拓印 · 共 ' + cl.length + ' 个世界</div>' +
              '<div class="st-wh-seal-grid">' +
              cl.map(function (item, idx) {
                const rk = (item.rank || 'A').charAt(0).toUpperCase();
                const cls = ['S', 'A', 'B', 'C'].indexOf(rk) >= 0 ? ' r-' + rk : ' r-A';
                return '<div class="st-wh-seal-card">' +
                  '<div class="st-wh-seal' + cls + '"><span>' + esc(rk) + '</span><i>评级</i></div>' +
                  '<div class="st-wh-seal-body">' +
                  '<div class="st-wh-seal-world">#' + (cl.length - idx) + '　' + esc(item.world || '无名世界') + '</div>' +
                  (item.title ? '<div class="st-wh-seal-title">「' + esc(item.title) + '」</div>' : '') +
                  '<div class="st-wh-seal-note">' + esc(item.note || '已圆满收束该世界线。') + '</div>' +
                  '</div></div>';
              }).join('') +
              '</div>';
          }


          // ============================================================
          // 世界历法工具：只做“能不能认出年月日”的判断，认不出就绝不猜
          // ============================================================
          function cnDigit(t) {
            if (!t) return NaN;
            t = String(t).replace(/^初/, '').replace(/^廿/, '二十').replace(/^卅/, '三十');
            const map = { '零': 0, '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
            let total = 0, num = 0, seen = false;
            for (let i = 0; i < t.length; i++) {
              const ch = t.charAt(i);
              if (ch === '十') { total += (num || 1) * 10; num = 0; seen = true; }
              else if (map[ch] !== undefined) { num = map[ch]; seen = true; }
              else return NaN;
            }
            if (!seen) return NaN;
            return total + num;
          }

          function parseWorldDate(s) {
            const str = String(s || '');
            if (!str || /不限时|无期限|永久|暂无/.test(str)) return null;
            // 2024年10月04日 08:00 / 2024-10-04
            let m = str.match(/(\d{4})\s*[年\-\/]\s*(\d{1,2})\s*[月\-\/]\s*(\d{1,2})/);
            if (m) return { y: +m[1], mo: +m[2], d: +m[3] };
            // 10月4日
            m = str.match(/(\d{1,2})\s*月\s*(\d{1,2})/);
            if (m) return { y: null, mo: +m[1], d: +m[2] };
            // 三月十七 / 三月二十
            m = str.match(/([一二三四五六七八九十]+)\s*月\s*(初[一二三四五六七八九十]|廿[一二三四五六七八九十]+|卅[一二三四五六七八九十]?|[一二三四五六七八九十]+)/);
            if (m) {
              const mo = cnDigit(m[1]), dd = cnDigit(m[2]);
              if (!isNaN(mo) && !isNaN(dd)) return { y: null, mo: mo, d: dd };
            }
            // 只剩年份的不算（末世第七年·冬 / 天元三年），交回给模型自己判
            return null;
          }


          function subClock(sub) {
            const dueText = String((sub && sub.due) || '');
            const nowRaw = String((appState.player && appState.player.date) || '');
            const now = parseWorldDate(nowRaw);
            const due = parseWorldDate(dueText);
            const plain = { text: dueText, left: null, expired: false, computable: false };
            if (!due || !now) return plain;
            const DAY = function (o, y) { return y * 372 + o.mo * 31 + o.d; };
            let diff;
            if (now.y !== null && due.y !== null) {
              diff = DAY(due, due.y) - DAY(now, now.y);
            } else if (now.y !== null || due.y !== null) {
              // 只有一方写了年份：给缺的那方补同一个年，再看是不是跨到了次年
              const y = now.y !== null ? now.y : due.y;
              diff = DAY(due, y) - DAY(now, y);
              if (diff < 0 && (now.mo - due.mo) > 6) diff += 372;
            } else {
              diff = (due.mo * 31 + due.d) - (now.mo * 31 + now.d);
              if (diff < 0 && (now.mo - due.mo) > 6) diff += 372;
            }
            return { text: dueText, left: diff, expired: diff < 0, computable: true };
          }


          function subClockLabel(sub) {
            const r = subClock(sub);
            if (!r.computable) return r.text ? ('⏳ ' + r.text) : '';
            if (r.expired) return '⏳ 已过期';
            if (r.left === 0) return '⏳ 今日到期';
            return '⏳ 还剩 ' + r.left + ' 天';
          }


          // ============================================================
          // 通用头像选择：任何头像点一下都能换（emoji / 链接 / 上传）
          // ============================================================
          // 九个，三乘三排一排正好。别再加，加多了选择器就变垃圾场
          const AVATAR_EMOJIS = ['🧭', '👑', '🦊', '🐱', '🦋', '🌹', '🔮', '🎭', '🌙'];

          function avatarOf(name) {
            const m = (appState.avatars && appState.avatars[String(name || '')]) || '';
            return m;
          }

          function setAvatarOf(name, v) {
            if (!name) return;
            if (!appState.avatars) appState.avatars = {};
            if (v) appState.avatars[String(name)] = v;
            else delete appState.avatars[String(name)];
            saveState();
          }

          // 头像框：不写死在头像里。按名字存一个框值，同一时刻只挂一个，所以永远不会叠。
          // 值有三种写法：''（素框）/ 预设 id（halo / rank1 / rank2）/ 一段图片地址（自己画的框图）
          const FRAME_PRESETS = [
            { id: '', name: '素框' },
            { id: 'rank1', name: '榜首·暗金' },
            { id: 'rank2', name: '前十·银线' }
          ];

          function frameOf(name) {
            const n = String(name || '');
            const m = appState.frames || {};
            // 记过就给记的值（'none' 表示明确选了素框），没记过才去翻老存档的光环开关
            if (Object.prototype.hasOwnProperty.call(m, n)) {
              const v = String(m[n] || '');
              return v === 'none' ? '' : v;
            }
            if (n === '__me__' && appState.flags && appState.flags.halo && appState.flags.haloOn !== false) return 'halo';
            return '';
          }

          // 存 'none' 而不是删键：删了就会被老存档的光环默认值顶回来，玩家点「素框」也不生效
          function setFrameOf(name, v) {
            if (!name) return;
            if (!appState.frames) appState.frames = {};
            appState.frames[String(name)] = v || 'none';
            saveState();
          }

          // 框是盖在头像上的一层，不吃点击。金流云那款是老样式，留在 is-halo 里，这里不重复挂。
          function frameHtml(name) {
            const f = frameOf(name);
            if (!f || f === 'halo') return '';
            if (/^https?:|^data:/i.test(f)) {
              return '<i class="st-wh-frame"><img src="' + esc(f) + '" alt="" /></i>';
            }
            return '<i class="st-wh-frame f-' + esc(String(f).replace(/[^a-z0-9_-]/gi, '')) + '"></i>';
          }

          // 禁选浮层：四个分组，点一下禁掉，再点放开
          function openBanPicker() {
            const old = hostDoc.getElementById('st-wh-ban-layer');
            if (old && old.parentNode) old.parentNode.removeChild(old);
            const lists = {
              world: WORLDS_LIST,
              relation: RELATIONS_LIST,
              placement: PLACEMENTS_LIST,
              genre: GENRES_LIST.slice(0, Math.max(1, GENRES_LIST.length - 1))
            };
            const layer = hostDoc.createElement('div');
            layer.id = 'st-wh-ban-layer';
            layer.className = 'st-wh-av-layer';
            layer.innerHTML = '<div class="st-wh-av-pop">' +
              '<div class="st-wh-av-title">🎲 随机禁选</div>' +
              '<div class="st-wh-hint" style="margin:0 0 10px;">点一下禁掉，一键随机时跳过；再点放开。</div>' +
              BAN_GROUPS.map(function (g) {
                const arr = lists[g.k] || [];
                return '<div class="st-wh-av-sub">' + g.t + '</div>' +
                  '<div class="st-wh-ban-wrap">' + arr.map(function (x) {
                    const off = isBanned(g.k, x.name);
                    return '<button type="button" class="st-wh-ban-chip' + (off ? ' off' : '') + '" data-k="' + g.k + '" data-n="' + esc(x.name) + '">' +
                      (x.icon ? x.icon + ' ' : '') + esc(x.name) + '</button>';
                  }).join('') + '</div>';
              }).join('') +
              '<div class="st-wh-av-row">' +
                '<button type="button" class="st-wh-mini-btn gray" id="st-wh-ban-clear">全部放开</button>' +
                '<button type="button" class="st-wh-mini-btn" id="st-wh-ban-done">完成</button>' +
              '</div>' +
            '</div>';
            hostDoc.body.appendChild(layer);

            const syncCount = function () {
              const b = hostDoc.getElementById('st-wh-compass-ban-btn');
              const t = b && b.querySelector('.tag');
              if (t) t.textContent = banCount() ? '已禁 ' + banCount() + ' 项' : '随机不抽这些';
            };
            layer.onclick = function (e) { if (e.target === layer) { if (layer.parentNode) layer.parentNode.removeChild(layer); } };
            layer.querySelectorAll('.st-wh-ban-chip').forEach(function (b) {
              b.onclick = function () {
                toggleBan(b.getAttribute('data-k'), b.getAttribute('data-n'));
                b.classList.toggle('off');
                syncCount();
              };
            });
            layer.querySelector('#st-wh-ban-clear').onclick = function () {
              appState.compassBan = { world: [], relation: [], placement: [], genre: [] };
              saveState();
              layer.querySelectorAll('.st-wh-ban-chip').forEach(function (b) { b.classList.remove('off'); });
              syncCount();
            };
            layer.querySelector('#st-wh-ban-done').onclick = function () {
              if (layer.parentNode) layer.parentNode.removeChild(layer);
              try { renderAllViews(); } catch (e) {}
            };
          }

          function closeAvatarPicker() {
            const old = hostDoc.getElementById('st-wh-av-layer');
            if (old && old.parentNode) old.parentNode.removeChild(old);
          }

          function openAvatarPicker(name, afterPick) {
            closeAvatarPicker();
            const layer = hostDoc.createElement('div');
            layer.id = 'st-wh-av-layer';
            layer.className = 'st-wh-av-layer';
            layer.innerHTML =
              '<div class="st-wh-av-pop">' +
                '<div class="st-wh-av-title">给「' + esc(String(name || '自己')) + '」换个头像</div>' +
                '<div class="st-wh-av-grid">' + AVATAR_EMOJIS.map(function (e) {
                  return '<button type="button" class="st-wh-av-emoji" data-e="' + e + '">' + e + '</button>';
                }).join('') + '</div>' +
                '<div class="st-wh-av-row">' +
                  '<input type="text" class="st-wh-input" id="st-wh-av-url" placeholder="图片链接 https://…" />' +
                  '<button type="button" class="st-wh-mini-btn amber" id="st-wh-av-apply">用链接</button>' +
                '</div>' +
                '<div class="st-wh-av-row">' +
                  '<label class="st-wh-mini-btn amber" style="flex:1;text-align:center;">上传图片<input type="file" id="st-wh-av-file" accept="image/*" style="display:none;" /></label>' +
                  '<button type="button" class="st-wh-mini-btn gray" id="st-wh-av-clear">恢复首字</button>' +
                  '<button type="button" class="st-wh-mini-btn" id="st-wh-av-cancel">取消</button>' +
                '</div>' +
                '<div class="st-wh-av-sub">头像框</div>' +
                '<div class="st-wh-av-grid" id="st-wh-av-frames">' +
                  (appState.flags && appState.flags.halo
                    ? '<button type="button" class="st-wh-av-emoji' + (frameOf(name) === 'halo' ? ' on' : '') + '" data-f="halo" title="万人迷·金流云">✦</button>'
                    : '') +
                  FRAME_PRESETS.map(function (f) {
                    const on = frameOf(name) === f.id;
                    return '<button type="button" class="st-wh-av-emoji' + (on ? ' on' : '') + '" data-f="' + f.id + '" title="' + esc(f.name) + '">' +
                      (f.id ? '▣' : '□') + '</button>';
                  }).join('') +
                  (frameOf(name) && frameOf(name) !== 'halo' && /^https?:|^data:/i.test(frameOf(name)) ? '<button type="button" class="st-wh-av-emoji on" data-f="__keep" title="当前：自绘框">🖼</button>' : '') +
                  '<label class="st-wh-av-emoji" title="上传一张框图（正方形、中间留空）">＋<input type="file" id="st-wh-av-framefile" accept="image/*" style="display:none;" /></label>' +
                '</div>' +
              '</div>';
            hostDoc.body.appendChild(layer);

            const done = function (v) {
              if (typeof afterPick === 'function') afterPick(v);
              else setAvatarOf(name, v);
              closeAvatarPicker();
              renderAllViews();
              showToast('✅ 头像已更换');
            };

            layer.onclick = function (e) { if (e.target === layer) closeAvatarPicker(); };
            layer.querySelectorAll('[data-e]').forEach(function (b) {
              b.onclick = function () { done(b.getAttribute('data-e')); };
            });
            layer.querySelector('#st-wh-av-apply').onclick = function () {
              const url = layer.querySelector('#st-wh-av-url').value.trim();
              if (!/^https?:\/\//i.test(url)) { showToast('⚠️ 请填 http(s) 开头的图片链接'); return; }
              done(url);
            };
            layer.querySelector('#st-wh-av-clear').onclick = function () {
              if (typeof afterPick === 'function') afterPick('');
              else setAvatarOf(name, '');
              closeAvatarPicker();
              renderAllViews();
            };
            layer.querySelector('#st-wh-av-cancel').onclick = closeAvatarPicker;
            // 选框：直接落到这个人头上，不动头像本身
            layer.querySelectorAll('[data-f]').forEach(function (b) {
              b.onclick = function () {
                const fv = b.getAttribute('data-f');
                if (fv === '__keep') return;
                setFrameOf(name, fv);
                layer.querySelectorAll('[data-f]').forEach(function (x) { x.classList.toggle('on', x === b); });
                try { renderAllViews(); } catch (e) {}
                showToast(fv ? '✅ 头像框已换' : '✅ 已换回素框');
              };
            });
            const frameFile = layer.querySelector('#st-wh-av-framefile');
            if (frameFile) frameFile.onchange = function (e) {
              const file = e.target.files && e.target.files[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = function () {
                const img = new Image();
                img.onload = function () {
                  // 框图要留边，缩太狠会糊；128 足够，再大 localStorage 顶不住
                  const size = 128;
                  const canvas = hostDoc.createElement('canvas');
                  canvas.width = size; canvas.height = size;
                  const ctx = canvas.getContext('2d');
                  ctx.drawImage(img, 0, 0, size, size);
                  setFrameOf(name, canvas.toDataURL('image/png'));
                  closeAvatarPicker();
                  renderAllViews();
                  showToast('✅ 自绘头像框已装上');
                };
                img.onerror = function () { showToast('⚠️ 图片读取失败'); };
                img.src = reader.result;
              };
              reader.readAsDataURL(file);
            };
            layer.querySelector('#st-wh-av-file').onchange = function (e) {
              const file = e.target.files && e.target.files[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = function () {
                const img = new Image();
                img.onload = function () {
                  const size = 96;
                  const canvas = hostDoc.createElement('canvas');
                  canvas.width = size; canvas.height = size;
                  const ctx = canvas.getContext('2d');
                  const s = Math.min(img.width, img.height);
                  ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
                  done(canvas.toDataURL('image/jpeg', 0.85));
                };
                img.onerror = function () { showToast('⚠️ 图片读取失败'); };
                img.src = reader.result;
              };
              reader.readAsDataURL(file);
            };
          }

          // 玩家手改完，要立刻把「当前这一楼」的快照改成改完的样子。
          // 不改的话，下一次打开面板会按楼层链把旧快照读回来，人又出现了——
          // 玩家会以为「删了又回来了」，其实是自己改的东西被上层状态盖掉。
          // 玩家在面板上直接改了东西（删人、改头像、手动修正）：这份状态也要挂到「当前最后一楼」上，
          // 否则下一次对账会把它当成「跟正文推出来的不一样」而覆盖回去。
          function commitCurrentStateToFloor() {
            try {
              const all = chatSegments();
              if (!all.length) return false;
              const last = all[all.length - 1];
              const sig = textSig(cleanSegText(last.text));
              if (!sig) return false;
              const s = ensureSyncState();
              s.lastIdx = Math.max(Number(s.lastIdx) || 0, Number(last.idx));
              saveFloorSnap(Number(last.idx), sig);
              saveState();
              return true;
            } catch (e) { return false; }
          }

          // 面板上的东西，玩家也应该能自己改。
          // 自动抽取再准也有出错的时候（抽到已删楼层的剧情、身份串了世界），
          // 与其等下一轮抽取自己修好，不如让人直接改。
          function openNpcEditor(name) {
            try {
              const p = appState.player;
              const list = Array.isArray(p.npcList) ? p.npcList : [];
              const idx = list.findIndex(function (x) { return x && String(x.name) === String(name); });
              if (idx < 0) { showToast('册子上没有这个人'); return; }
              const n = list[idx];
              const ov = hostDoc.createElement('div');
              ov.className = 'st-wh-npcedit-ov';
              const F = function (k, label, ph) {
                return '<label class="st-wh-npcedit-row"><b>' + label + '</b>' +
                  '<input data-k="' + k + '" value="' + esc(n[k] || '') + '" placeholder="' + (ph || '') + '" /></label>';
              };
              ov.innerHTML =
                '<div class="st-wh-npcedit">' +
                  '<div class="st-wh-npcedit-hd">编辑 · ' + esc(n.name || '') + '</div>' +
                  '<div class="st-wh-npcedit-bd">' +
                    F('name', '姓名') +
                    F('role', '身份', '在这个世界长期成立的身份') +
                    F('state', '状态', '在场 / 离场 / 死亡') +
                    F('affinity', '好感', '0~100') +
                    F('location', '所在地') +
                    F('persona', '脾性') +
                    F('want', '想要') +
                    F('plan', '接下来') +
                    F('secret', '暗处') +
                    F('note', '动向') +
                  '</div>' +
                  '<div class="st-wh-npcedit-ft">' +
                    '<button type="button" class="st-wh-npcedit-del">删除此人</button>' +
                    '<span style="flex:1"></span>' +
                    '<button type="button" class="st-wh-npcedit-cancel">取消</button>' +
                    '<button type="button" class="st-wh-npcedit-save">保存</button>' +
                  '</div>' +
                '</div>';
              const close = function () { try { ov.remove(); } catch (e) {} };
              ov.onclick = function (ev) { if (ev.target === ov) close(); };
              ov.querySelector('.st-wh-npcedit-cancel').onclick = close;
              ov.querySelector('.st-wh-npcedit-save').onclick = function () {
                const _oldName = String(n.name || '');
                ov.querySelectorAll('[data-k]').forEach(function (inp) {
                  const k = inp.getAttribute('data-k');
                  const v = String(inp.value || '').trim();
                  if (k === 'name') { if (v) n.name = v; return; }
                  n[k] = v;
                });
                n.met = '1';
                delete n.stale;
                // 改的如果正是「对方马甲」或「我的马甲」那个人，主页那两行要跟着变，
                // 否则册子上写着新名，首页还挂着旧名，下一页模型照着旧名写，又回到老样子。
                try {
                  const _newName = String(n.name || '');
                  const _role = String(n.role || '').trim();
                  if (p.charMask && p.charMask === _oldName) {
                    p.charMask = _newName;
                    if (_role) p.charMaskTitle = _role;
                  }
                  if (p.userMask && p.userMask === _oldName) {
                    p.userMask = _newName;
                    if (_role) p.userMaskTitle = _role;
                  }
                  // 身份锁里的旧名也要换掉，不然下一轮抽取会把旧名按锁写回来
                  if (appState._lockedMask && typeof appState._lockedMask === 'object') {
                    Object.keys(appState._lockedMask).forEach(function (k) {
                      const v = appState._lockedMask[k];
                      if (!v) return;
                      if (v.ta && v.ta === _oldName) { v.ta = _newName; if (_role) v.taTitle = _role; }
                      if (v.me && v.me === _oldName) { v.me = _newName; if (_role) v.meTitle = _role; }
                    });
                  }
                } catch (e) {}
                saveState();
                try { injectLore(); } catch (e) {}
                appState.holdState = true;
                commitCurrentStateToFloor();
                renderAllViews();
                close();
                showToast('已保存');
              };
              let _armed = false;
              const delBtn = ov.querySelector('.st-wh-npcedit-del');
              delBtn.onclick = function () {
                if (!_armed) {
                  _armed = true;
                  delBtn.textContent = '再点一次确认删除';
                  setTimeout(function () { _armed = false; try { delBtn.textContent = '删除此人'; } catch (e) {} }, 4000);
                  return;
                }
                // 删干净：册子、好感账、头像、马甲、身份锁，一处不留
                list.splice(idx, 1);
                const nm = String(n.name || '');
                try { if (appState.affinityShown) delete appState.affinityShown[nm]; } catch (e) {}
                try { if (appState.affinityPaid) delete appState.affinityPaid[nm]; } catch (e) {}
                try { if (appState.avatars) delete appState.avatars[nm]; } catch (e) {}
                try {
                  if (p.charMask === nm) { p.charMask = ''; p.charMaskTitle = ''; }
                  if (p.userMask === nm) { p.userMask = ''; p.userMaskTitle = ''; }
                  if (appState._lockedMask) {
                    Object.keys(appState._lockedMask).forEach(function (k) {
                      const v = appState._lockedMask[k];
                      if (v && v.ta === nm) { v.ta = ''; v.taTitle = ''; }
                      if (v && v.me === nm) { v.me = ''; v.meTitle = ''; }
                    });
                  }
                } catch (e) {}
                saveState();
                try { injectLore(); } catch (e) {}
                appState.holdState = true;
                commitCurrentStateToFloor();
                renderAllViews();
                close();
                showToast('已从册子上删除：' + nm);
              };
              hostDoc.body.appendChild(ov);
            } catch (e) { console.warn('[万界快穿面板] 编辑面板失败', e); }
          }

          // ============================================================
          // 渲染护栏：一个 900 行的巨型 render 里任何一行抛错，都会留下「半截 DOM」——
          // 按钮的 onclick 还没绑上，玩家点哪儿都没反应，看着就是整个面板卡死。
          // 这里加三件事：重入保护（渲染中再被叫一次直接忽略）、整块兜底、出错时给一个能点的修复条。
          // ============================================================
          let _renderingViews = false;
          let _renderFailCount = 0;
          function renderAllViews() {
            if (_renderingViews) return;
            _renderingViews = true;
            try {
              renderAllViewsInner();
              _renderFailCount = 0;
            } catch (e) {
              _renderFailCount += 1;
              try { console.error('[万界快穿面板] 渲染失败（第 ' + _renderFailCount + ' 次）', e); } catch (e2) {}
              try { showRenderCrash(e); } catch (e3) {}
            } finally {
              _renderingViews = false;
              try { updatePageNav(); } catch (e4) {}
            }
          }

          function showRenderCrash(err) {
            const id = 'st-wh-crash-bar';
            let bar = hostDoc.getElementById(id);
            if (!bar) {
              bar = hostDoc.createElement('div');
              bar.id = id;
              bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:99999;' +
                'max-width:92vw;padding:10px 12px;border-radius:10px;background:#3A2430;color:#fff;' +
                'font:12px/1.5 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);display:flex;gap:10px;align-items:center;';
              hostDoc.body.appendChild(bar);
            }
            const msg = String((err && err.message) || err || '未知错误').slice(0, 120);
            bar.innerHTML = '<span style="flex:1;">⚠️ 面板渲染出错：' + esc(msg) + '</span>' +
              '<button type="button" id="st-wh-crash-fix" style="border:0;border-radius:8px;padding:6px 10px;background:#F2D9E6;color:#3A2430;font-weight:700;">修复面板</button>' +
              '<button type="button" id="st-wh-crash-x" style="border:0;background:transparent;color:#fff;opacity:.7;">✕</button>';
            const fix = bar.querySelector('#st-wh-crash-fix');
            if (fix) fix.onclick = function () {
              try { bar.remove(); } catch (e) {}
              // 重建整个面板 DOM：把半截状态扔掉重来，比让玩家自己刷新页面温和
              try { closeModal(); } catch (e) {}
              setTimeout(function () { try { openPanel(); } catch (e) {} }, 60);
            };
            const x = bar.querySelector('#st-wh-crash-x');
            if (x) x.onclick = function () { try { bar.remove(); } catch (e) {} };
          }

          function renderAllViewsInner() {
            try { updateSyncWarn(); } catch (e) {}
            // 删楼之后玩家第一件事就是打开面板看：这里只做一次「状态对账」，不做名字核验。
            // 名字核验（撤销正文里找不到的人）只在确认动过楼的时候做——
            // 每次开面板都按名字撤人，简称一多就会误撤，玩家看到的是「人物册自己少人」。
            try {
              if (!renderAllViews._reconciling && !isUntouchedScope()) {
                renderAllViews._reconciling = true;
                reconcileToFloors(chatSegments());
              }
            } catch (e) {} finally {
              try { renderAllViews._reconciling = false; } catch (e) {}
            }
            const wrap = hostDoc.getElementById('st-wh-modal-wrap');
            if (!wrap || !wrap.classList.contains('open')) return;
            const p = appState.player;
            const names = getNames();
            try { syncFixBox(); } catch (e) {}

            const topCoins = hostDoc.getElementById('st-wh-top-coins');
            if (topCoins) topCoins.textContent = '⭐ ' + p.coins;
            renderRankBox();
            try { renderChoicePane(); } catch (e) {}

            const pendBox = hostDoc.getElementById('st-wh-pending');
            const pendTxt = hostDoc.getElementById('st-wh-pending-txt');
            if (pendBox) {
              const list = Array.isArray(appState.pending) ? appState.pending : [];
              if (list.length) {
                pendBox.style.display = 'flex';
                if (pendTxt) {
                  const lastOne = String(pendText(list[list.length - 1]) || '');
                  const action = (lastOne.match(/^\[([^\]]+)\]/) || [])[1] || lastOne.replace(/\s+/g, ' ').slice(0, 16);
                  pendTxt.textContent = '📥 已挂载 ' + list.length + ' 项变动（下一轮自动带上，不占输入框）· 最新：' + action;
                }
              } else {
                pendBox.style.display = 'none';
              }
            }

            const setTxt = function (id, val) {
              const el = hostDoc.getElementById(id);
              if (el) el.textContent = (val === undefined || val === null || val === '') ? '—' : val;
            };

            const bindBox = hostDoc.getElementById('st-wh-bind-card');
            if (bindBox) {
              if (!appState.flags || !appState.flags.bound) {
                bindBox.innerHTML = '<div class="st-wh-card" style="border-left-color:var(--wh-red);">' +
                  '<div><strong>⚠️ 这个档还没有完成首次绑定</strong></div>' +
                  '<div class="st-wh-hint" style="margin:4px 0 8px;">请点击下方按钮触发开场绑定剧情，完成后可返回时空罗盘挑选副本……</div>' +
                  '<button type="button" class="st-wh-submit-btn" id="st-wh-bind-btn" style="width:100%;">立即开始绑定 · 第一次穿越（一键直发）</button>' +
                  '</div>';
                const bb = bindBox.querySelector('#st-wh-bind-btn');
                if (bb) {
                  bb.onclick = function () {
                    sendAndTriggerAI('[首次绑定]\n[要演]: 开场绑定剧情，完整演出', true, { onSent: markBound });
                  };
                }
              } else {
                bindBox.innerHTML = '';
              }
            }

            const avBox = hostDoc.getElementById('st-wh-home-avatar');
            if (avBox) {
              const av = p.avatar || '🧭';
              if (/^(https?:|data:image)/i.test(av)) {
                avBox.innerHTML = '<img src="' + av.replace(/"/g, '&quot;') + '" alt="avatar" />';
              } else {
                avBox.textContent = av;
              }
              const haloOn = frameOf('__me__') === 'halo';
              avBox.classList.toggle('is-halo', haloOn);
              avBox.title = haloOn ? '点击更换头像（万人迷光环已佩戴）' : '点击更换头像';
            }

            const clSpan = hostDoc.getElementById('st-wh-home-cleared');
            if (clSpan) {
              const cl = Array.isArray(p.cleared) ? p.cleared : [];
              clSpan.textContent = String(cl.length || 0);
            }
            renderClearedAlbum();

            setTxt('st-wh-home-name', names.user);
            // 这一行以前直接抄模型写的字段。模型爱写「副本探索中」，玩家一步没走也被写成探索中，
            // 于是首页和罗盘互相打架。谁在哪儿由面板自己判，模型只提供素材，不提供状态。
            const _inRealWorld = zoneMode() === 'inst' && !!String(zoneWorld() || '').trim();
            // 主世界没有名字。模型给它编过名字，那是正文里的地名，不是这个世界叫什么。
            // 不在副本里就写「原主世界」，一个专有名词都不带。
            setTxt('st-wh-home-world', _inRealWorld ? String(zoneWorld()) : '主世界');
            setTxt('st-wh-home-status', _inRealWorld ? '副本探索中' : '待机中');
            // 主世界那句不要中间的间隔点：读起来就是「主世界待机中」。
            // 进了副本才是「某个世界·副本探索中」。
            try {
              const _wv = hostDoc.getElementById('st-wh-home-world');
              const _dot = _wv && _wv.parentNode ? _wv.parentNode.querySelector('.st-wh-world-dot') : null;
              if (_dot) _dot.style.display = _inRealWorld ? '' : 'none';
            } catch (e) {}
            const modeTag = String(p.mode || '').match(/模式\s*([ABC])/);
            const modeTagEl = hostDoc.getElementById('st-wh-home-modetag');
            if (modeTagEl) {
              if (modeTag) { modeTagEl.textContent = '模式' + modeTag[1]; modeTagEl.style.display = 'inline-block'; }
              else { modeTagEl.textContent = ''; modeTagEl.style.display = 'none'; }
            }
            const _maskLine = function (name, title) {
              const n = cleanMask(name || '');
              const t = String(title || '').trim();
              if (!n && !t) return '本世界身份未明';
              if (!n) return '未明 · ' + t;
              return t ? (n + ' · ' + t) : n;
            };
            setTxt('st-wh-home-umask', _maskLine(p.userMask, p.userMaskTitle));
            // 「对方马甲」这一行取消了：它和人物册是两份数据，改了这边不改那边，
            // 首页永远挂着一个删不掉的名字。对方在这个世界叫什么，看他自己的卡。
            setTxt('st-wh-home-cmask', _maskLine(p.charMask, p.charMaskTitle));
            setTxt('st-wh-home-scene', p.scene);
            const setBar = function (fillId, numId, v) {
              const parsed = parseInt(String(v === undefined || v === null ? '' : v).replace(/[^0-9-]/g, ''), 10);
              const val = isNaN(parsed) ? 100 : Math.max(0, Math.min(100, parsed));
              const fillEl = hostDoc.getElementById(fillId);
              if (fillEl) {
                const prevVal = appState['_prev_' + fillId];
                appState['_prev_' + fillId] = val;
                if (prevVal !== undefined && val < prevVal) {
                  fillEl.classList.remove('hit');
                  void fillEl.offsetWidth;
                  fillEl.classList.add('hit');
                }
                fillEl.style.width = val + '%';
                if (val <= 30) fillEl.classList.add('low'); else fillEl.classList.remove('low');
              }
              const numEl = hostDoc.getElementById(numId);
              if (numEl) numEl.textContent = val + '/100';
            };
            setBar('st-wh-hp-fill', 'st-wh-hp-num', p.hp);
            setBar('st-wh-sp-fill', 'st-wh-sp-num', p.sp);
            const condVal = (p.cond || '').trim() || '正常';
            const condChip = hostDoc.getElementById('st-wh-home-cond');
            if (condChip) {
              const bad = /重伤|中毒|感染|昏迷|濒死|休克|骨折|失血|流血|濒危|虚弱至极/.test(condVal);
              const warn = /轻伤|受伤|擦伤|疲惫|疲劳|虚弱|饥饿|口渴|透支|乏力|宿醉|失眠|疼痛|发烧|低烧|不适|头晕/.test(condVal);
              condChip.textContent = condVal;
              condChip.className = 'st-wh-cond-chip ' + (bad ? 'lv-bad' : (warn ? 'lv-warn' : 'lv-ok'));
            }
            setTxt('st-wh-home-date', (p.date || '').trim() || '未记录');
            setTxt('st-wh-home-desire', p.desire || '未明');
            try {
              const pctEl = hostDoc.getElementById('st-wh-home-desire-pct');
              const whyEl = hostDoc.getElementById('st-wh-home-desire-why');
              const _raw = String(p.desirePct === undefined || p.desirePct === null ? '' : p.desirePct).trim();
              const _pct = _raw === '' ? null : Number(_raw);
              if (pctEl) {
                const _has = (_pct !== null && !isNaN(_pct));
                pctEl.className = 'st-wh-desire-pct' + (_has && _pct >= 100 ? ' done' : '');
                // 还没判就写「未判定」，判过就只写那一档，不给选项、不给按钮
                pctEl.textContent = _has ? (String(_pct) + '%') : '未判定';
              }
              if (whyEl) {
                const bits = [];
                if (p.desireWhy) bits.push('依据：' + p.desireWhy);
                if (Number(p.desireAt) >= 0) bits.push('判于第 ' + p.desireAt + ' 楼');
                whyEl.textContent = bits.join(' · ');
              }
            } catch (e) {}

            const tiSpan = hostDoc.getElementById('st-wh-home-titles');
            if (tiSpan) {
              const all = (Array.isArray(p.cleared) ? p.cleared : []).filter(function (x) { return x && x.title; });
              if (!all.length) {
                tiSpan.textContent = '暂无称号';
                tiSpan.style.cursor = 'default';
                tiSpan.title = '';
                tiSpan.onclick = null;
              } else {
                let tidx = parseInt(appState.ui.titleIdx, 10);
                if (!isFinite(tidx) || tidx < 0) tidx = 0;
                tidx = tidx % all.length;
                appState.ui.titleIdx = tidx;
                const cur = all[tidx] || {};
                tiSpan.innerHTML = '<span class="st-wh-album-title-pill">「' + esc(cur.title || '') + '」</span>'
                  + (all.length > 1 ? '<span class="st-wh-title-count">' + (tidx + 1) + '/' + all.length + ' ⇄</span>' : '');
                tiSpan.title = all.length > 1 ? ('来自副本：' + (cur.world || '未知') + '（点击切换称号）') : ('来自副本：' + (cur.world || '未知'));
                if (all.length > 1) {
                  tiSpan.style.cursor = 'pointer';
                  tiSpan.onclick = function (ev) {
                    ev.stopPropagation();
                    appState.ui.titleIdx = (tidx + 1) % all.length;
                    saveState();
                    renderAllViews();
                  };
                } else {
                  tiSpan.style.cursor = 'default';
                  tiSpan.onclick = null;
                }
              }
            }

            const chkNative = hostDoc.getElementById('st-wh-chk-native');
            const chkBall = hostDoc.getElementById('st-wh-chk-ball');
            if (chkNative) chkNative.checked = !!appState.ui.showNativeBtn;
            if (chkBall) chkBall.checked = !!appState.ui.showFloatBall;
            const chkChatOnly = hostDoc.getElementById('st-wh-chk-chatonly');
            if (chkChatOnly) chkChatOnly.checked = appState.ui.chatOnly !== false;

            // 罗盘：折叠摘要
            const foldV = function (id, txt) {
              const el = hostDoc.getElementById(id);
              if (el) el.textContent = txt || '—';
            };
            foldV('st-wh-fold-v1', selectedCompass.mode);
            foldV('st-wh-fold-v2', selectedCompass.customRelation || selectedCompass.relation);
            foldV('st-wh-fold-v3', selectedCompass.customPlacement || selectedCompass.placement);
            foldV('st-wh-fold-v4', selectedCompass.world);
            foldV('st-wh-fold-v5', selectedCompass.customGenre || selectedCompass.genre);

            // 罗盘：模式
            const modesBox = hostDoc.getElementById('st-wh-compass-modes');
            if (modesBox) {
              modesBox.innerHTML = MODES_LIST.map(function (m) {
                return '<button type="button" class="st-wh-item-btn ' + (selectedCompass.mode === m.name ? 'selected' : '') + '" data-mode="' + esc(m.name) + '"><strong>' + esc(m.name) + '</strong><span class="tag">' + esc(m.desc) + '</span></button>';
              }).join('');
              modesBox.querySelectorAll('.st-wh-item-btn').forEach(function (btn) {
                btn.onclick = function () {
                  selectedCompass.mode = btn.getAttribute('data-mode');
                  renderAllViews();
                };
              });
            }

            // 罗盘：关系
            const relsBox = hostDoc.getElementById('st-wh-compass-rels');
            if (relsBox) {
              relsBox.innerHTML = RELATIONS_LIST.map(function (r) {
                return '<button type="button" class="st-wh-item-btn ' + (selectedCompass.relation === r.name ? 'selected' : '') + '" data-rel="' + esc(r.name) + '"><strong>' + r.icon + ' ' + esc(r.name) + '</strong></button>';
              }).join('');
              relsBox.querySelectorAll('.st-wh-item-btn').forEach(function (btn) {
                btn.onclick = function () {
                  selectedCompass.relation = btn.getAttribute('data-rel');
                  const relInput = hostDoc.getElementById('st-wh-custom-relation');
                  if (relInput) relInput.value = '';
                  renderAllViews();
                };
              });
            }

            // 罗盘：落点
            const placeBox = hostDoc.getElementById('st-wh-compass-placements');
            if (placeBox) {
              placeBox.innerHTML = PLACEMENTS_LIST.map(function (r) {
                return '<button type="button" class="st-wh-item-btn ' + (selectedCompass.placement === r.name ? 'selected' : '') + '" data-place="' + esc(r.name) + '"><strong>' + r.icon + ' ' + esc(r.name) + '</strong></button>';
              }).join('');
              placeBox.querySelectorAll('.st-wh-item-btn').forEach(function (btn) {
                btn.onclick = function () {
                  selectedCompass.placement = btn.getAttribute('data-place');
                  const pi = hostDoc.getElementById('st-wh-custom-placement');
                  if (pi) pi.value = '';
                  renderAllViews();
                };
              });
            }

            // 罗盘：世界
            const worldsBox = hostDoc.getElementById('st-wh-compass-worlds');
            if (worldsBox) {
              worldsBox.innerHTML = WORLDS_LIST.map(function (w) {
                return '<button type="button" class="st-wh-item-btn ' + (selectedCompass.world === w.name ? 'selected' : '') + '" data-world="' + esc(w.name) + '"><strong>' + w.icon + ' ' + esc(w.name) + '</strong><span class="tag">' + esc(w.tag) + '</span></button>';
              }).join('') +
                '<div style="display:flex;gap:8px;align-items:stretch;">' +
                  '<button type="button" class="st-wh-item-btn" id="st-wh-compass-rand-btn" style="flex:1 1 auto;background:var(--wh-chip-bg);border-color:var(--wh-text2);"><strong>🎲 随机副本 + 随机关系</strong><span class="tag">手气不错</span></button>' +
                  '<button type="button" class="st-wh-item-btn" id="st-wh-compass-ban-btn" style="flex:0 0 auto;width:auto;justify-content:center;background:var(--wh-chip-bg);"><strong>🚫 禁选</strong><span class="tag">' + (banCount() ? '已禁 ' + banCount() + ' 项' : '随机不抽这些') + '</span></button>' +
                '</div>';

              worldsBox.querySelectorAll('.st-wh-item-btn[data-world]').forEach(function (btn) {
                btn.onclick = function () {
                  selectedCompass.world = btn.getAttribute('data-world');
                  selectedCompass.picked = true;
                  const c = hostDoc.getElementById('st-wh-custom-world-input');
                  if (c) c.value = '';
                  renderAllViews();
                };
              });
              const randBtn = hostDoc.getElementById('st-wh-compass-rand-btn');
              if (randBtn) {
                randBtn.onclick = function () {
                  const rw = pickAllowed(WORLDS_LIST, 'world');
                  const rr = pickAllowed(RELATIONS_LIST, 'relation');
                  const pp = pickAllowed(PLACEMENTS_LIST, 'placement');
                  const gg = pickAllowed(GENRES_LIST.slice(0, Math.max(1, GENRES_LIST.length - 1)), 'genre');
                  selectedCompass.world = rw.name;
                  selectedCompass.relation = rr.name;
                  selectedCompass.placement = pp.name;
                  selectedCompass.genre = gg.name;
                  selectedCompass.customGenre = '';
                  const gi2 = hostDoc.getElementById('st-wh-custom-genre');
                  if (gi2) gi2.value = '';
                  const pi2 = hostDoc.getElementById('st-wh-custom-placement');
                  if (pi2) pi2.value = '';
                  const c = hostDoc.getElementById('st-wh-custom-world-input');
                  if (c) c.value = '';
                  const rel = hostDoc.getElementById('st-wh-custom-relation');
                  if (rel) rel.value = '';
                  renderAllViews();
                  showToast('🎲 已随机：' + rw.name + ' + ' + pp.name + ' + ' + rr.name + ' + ' + gg.name);
                };
              }
              const banBtn = hostDoc.getElementById('st-wh-compass-ban-btn');
              if (banBtn) banBtn.onclick = openBanPicker;
            }

            // 罗盘：原作类型（4-4-3 十一格）
            const genresBox = hostDoc.getElementById('st-wh-compass-genres');
            if (genresBox) {
              const curGenre = selectedCompass.customGenre || selectedCompass.genre;
              genresBox.innerHTML = GENRES_LIST.map(function (g) {
                return '<button type="button" class="st-wh-gbtn' + (curGenre === g.name ? ' on' : '') + '" data-genre="' + esc(g.name) + '"><span>' + g.icon + '</span><span>' + esc(g.name) + '</span></button>';
              }).join('');
              genresBox.querySelectorAll('.st-wh-gbtn').forEach(function (btn) {
                btn.onclick = function () {
                  selectedCompass.genre = btn.getAttribute('data-genre');
                  const gi = hostDoc.getElementById('st-wh-custom-genre');
                  if (gi) gi.value = '';
                  selectedCompass.customGenre = '';
                  renderAllViews();
                };
              });
            }

            // 副本未结算时锁住罗盘，防止误开新世界。
            // 锁的前提是「真的在这个副本里」：状态位说在副本，还得有进副本那一刻记下的世界名。
            // 只有状态位就锁，就会出现「一步都没走、锁先挂上」——
            // 玩家要的是能挑世界，不是先跟他解释为什么不用挑。
            const locked = inInstance() && !!String(zoneWorld() || '').trim();
            const lockBox = hostDoc.getElementById('st-wh-compass-lock');
            if (lockBox) {
              lockBox.style.display = locked ? 'block' : 'none';
              if (locked) {
                lockBox.innerHTML = '⚠️ 当前副本还没结算，不能开启新的平行世界。<br>先结算脱离，再挑下一个世界。<br>' +
                  '<button type="button" class="st-wh-mini-btn" id="st-wh-compass-settle" style="margin-top:8px;">立即结算脱离</button>' +
                  '<button type="button" class="st-wh-mini-btn gray" id="st-wh-compass-unlock" style="margin-top:8px;margin-left:6px;">其实我还没进世界</button>';
                const ub = lockBox.querySelector('#st-wh-compass-unlock');
                if (ub) {
                  ub.onclick = function () {
                    // 玩家说没进，那就是没进：这一步立刻生效，不再等抽取器点头。
                    leaveDungeon({ discard: true, keepSince: false });
                    appState.player.status = '原主世界·待机中';
                    saveState();
                    renderAllViews();
                    showToast('🔓 已解锁，可以挑世界了');
                  };
                }
                const sb = lockBox.querySelector('#st-wh-compass-settle');
                if (sb) {
                  sb.onclick = function () {
                    armSettle(this, function () {
                      leaveDungeon({ settle: true });
                      sendAndTriggerAI('[结算脱离副本]\n[结算]: 发放星币与结算评价\n[清理]: 清点行囊，东西都带走，不要演道具消失\n[去向]: 返回主世界进入副本前的那一秒', true);
                    });
                  };
                }
              }
            }
            ['st-wh-compass-modes', 'st-wh-compass-rels', 'st-wh-compass-placements', 'st-wh-compass-worlds', 'st-wh-compass-genres', 'st-wh-custom-relation', 'st-wh-custom-placement', 'st-wh-custom-genre', 'st-wh-compass-composer'].forEach(function (id) {
              const el = hostDoc.getElementById(id);
              if (el) el.classList.toggle('st-wh-locked', locked);
            });

            // 外观：主题
            const wrapTheme = hostDoc.getElementById('st-wh-modal-wrap');
            const curTheme = (appState.ui && appState.ui.theme) || 'stone';
            if (wrapTheme) wrapTheme.setAttribute('data-theme', curTheme);
            try {
              const rootEl = (hostDoc && hostDoc.documentElement) || document.documentElement;
              if (rootEl) {
                if (curTheme === 'purple') rootEl.removeAttribute('data-wh-theme');
                else rootEl.setAttribute('data-wh-theme', curTheme);
              }
            } catch (e) {}
            const themeBox = hostDoc.getElementById('st-wh-theme-pick');
            if (themeBox) {
              themeBox.innerHTML = THEME_LIST.map(function (t) {
                return '<button type="button" class="st-wh-gbtn' + (curTheme === t.id ? ' on' : '') + '" data-theme-id="' + t.id + '"><span>' + esc(t.name) + '</span><span style="font-size:9px;opacity:.75;">' + esc(t.desc) + '</span></button>';
              }).join('');
              themeBox.querySelectorAll('.st-wh-gbtn').forEach(function (btn) {
                btn.onclick = function () {
                  appState.ui.theme = btn.getAttribute('data-theme-id');
                  saveState();
                  renderAllViews();
                  showToast('🎨 已换配色');
                };
              });
            }

            updateCompassPreview();

            // 委托
            setTxt('st-wh-q-main-title', p.mainQuestTitle || '暂无主线');
            setTxt('st-wh-q-main-desc', p.mainQuestDesc || '开启副本后自动下发');
            const _mq = Math.max(0, Math.min(100, parseInt(p.mainQuestProgress, 10) || 0));
            setTxt('st-wh-q-main-reward', _mq + '/100');
            const _mqf = hostDoc.getElementById('st-wh-main-fill');
            if (_mqf) _mqf.style.width = _mq + '%';
            setTxt('st-wh-sub-count', p.subs.filter(function (s) {
              return s && !s.stale && !/已完成|已过期/.test(String(s.status || ''));
            }).length);
            setTxt('st-wh-pool-count', p.pool.length);

            const subList = hostDoc.getElementById('st-wh-sub-list');
            if (subList) {
              if (!p.subs.length) {
                subList.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">还没有接取支线。去下面挑一条，或者先打听消息刷新。</div>';
              } else {
                subList.innerHTML = p.subs.map(function (s, i) {
                  var st = String(s.status || '进行中');
                  var clock = subClock(s);
                  if (clock.expired && !/已完成/.test(st)) st = '已过期';
                  var isDone = /已完成/.test(st);
                  var canClaim = /可交付/.test(st) && !clock.expired;
                  var deadline = /作废|失败|超时|已过期/.test(st);
                  var clockTxt = subClockLabel(s);
                  var actBtn = isDone
                    ? '<button type="button" class="st-wh-mini-btn gray" disabled>已完成</button>'
                    : (canClaim
                      ? '<button type="button" class="st-wh-mini-btn amber" data-claim="' + i + '">领奖</button>'
                      : (deadline
                        ? '<button type="button" class="st-wh-mini-btn gray" disabled>已过期</button>'
                        : '<button type="button" class="st-wh-mini-btn gray" data-lock="' + i + '">待完成</button>'));
                  var cardCls = 'st-wh-quest-card' + (canClaim ? ' diff-easy' : (deadline ? ' diff-hard' : ''));
                  return '<div class="' + cardCls + '" style="margin-bottom:8px;display:flex;flex-direction:row;align-items:stretch;gap:10px;">' +
                    '<div style="flex:1 1 auto;min-width:0;">' +
                      '<div class="st-wh-quest-title" style="display:block;margin-bottom:6px;">🔹 ' + esc(s.desc) + '</div>' +
                      (s.detail ? '<div style="margin-bottom:6px;font-size:11px;color:var(--wh-text2);line-height:1.5;">' + esc(s.detail) + '</div>' : '') +
                      (function () {
                        var chipColor = canClaim ? 'var(--wh-green-ink)' : (deadline ? 'var(--wh-red-dark)' : 'var(--wh-text2)');
                        var chipBg = canClaim ? 'var(--wh-green-bg)' : (deadline ? 'var(--wh-pink-bg)' : 'var(--wh-chip-bg)');
                        var chipBd = canClaim ? 'var(--wh-green)' : (deadline ? 'var(--wh-pink-bg)' : 'var(--wh-chip-bg)');
                        return '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;">' +
                          '<span style="display:inline-block;padding:2px 9px;border-radius:11px;font-size:11px;line-height:1.5;letter-spacing:.5px;border:1px solid ' + chipBd + ';background:' + chipBg + ';color:' + chipColor + ';box-shadow:0 1px 0 rgba(0,0,0,.06) inset;">' + esc(st) + '</span>' +
                          '<span style="font-size:12px;color:var(--wh-text2);">奖励 ' + esc(s.reward || '—') + '</span>' +
                          (clockTxt ? '<span style="font-size:11px;color:' + (clock.expired ? 'var(--wh-red-dark)' : 'var(--wh-text2)') + ';">' + esc(clockTxt) + '</span>' : '') +
                          '</div>';
                      })() +
                    '</div>' +
                    '<div style="flex:0 0 auto;display:flex;flex-direction:column;justify-content:center;gap:6px;min-width:76px;">' +
                      actBtn +
                      '<button type="button" class="st-wh-mini-btn gray" data-drop="' + i + '">放弃</button>' +
                    '</div>' +
                    '</div>';
                }).join('');
                subList.querySelectorAll('[data-claim]').forEach(function (btn) {
                  btn.onclick = function () { claimCommission(Number(btn.getAttribute('data-claim'))); };
                });
                subList.querySelectorAll('[data-lock]').forEach(function (btn) {
                  btn.onclick = function () { showToast('⚠️ 还没到可交付状态，等剧情推进'); };
                });
                subList.querySelectorAll('[data-drop]').forEach(function (btn) {
                  btn.onclick = function () { dropCommission(Number(btn.getAttribute('data-drop'))); };
                });
              }
            }

            const poolList = hostDoc.getElementById('st-wh-pool-list');
            if (poolList) {
              if (!p.pool.length) {
                poolList.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">当前没有可接委托。点下方按钮在附近打听消息。</div>';
              } else {
                poolList.innerHTML = p.pool.map(function (q, i) {
                  const big = isBigQuest(q.diff);
                  const diffCls = big ? 'diff-hard' : (/狗血|寻常/.test(String(q.diff || '')) ? 'diff-mid' : 'diff-easy');
                  const head = big
                    ? '<span class="st-wh-quest-title">🌊 风浪越大鱼越大</span>'
                    : '<span class="st-wh-quest-title">📜 ' + esc(q.title) + '</span>';
                  const meta = big
                    ? '<div class="st-wh-quest-meta"><span>内容：接了才知道</span><span>报酬：' + esc(q.reward) + '星币</span><span>时效：' + esc(q.expire) + '</span></div>'
                    : ('<div class="st-wh-quest-meta"><span>难度：' + esc(q.diff) + '</span><span>奖励：' + esc(q.reward) + '星币</span><span>时效：' + esc(q.expire) + '</span></div>' +
                      (q.detail ? '<div style="margin-top:5px;font-size:11px;color:var(--wh-text2);line-height:1.5;">' + esc(q.detail) + '</div>' : ''));
                  return '<div class="st-wh-quest-card ' + diffCls + '" style="margin-bottom:8px;">' +
                    '<div class="st-wh-quest-top">' + head +
                    '<button type="button" class="st-wh-mini-btn" data-accept="' + i + '">接取</button></div>' +
                    meta +
                    '</div>';
                }).join('');
                poolList.querySelectorAll('[data-accept]').forEach(function (btn) {
                  btn.onclick = function () { acceptCommission(Number(btn.getAttribute('data-accept'))); };
                });
              }
            }

            // ============================================================
            // 人脉雷达整页的闸门：主世界就休眠
            // ------------------------------------------------------------
            // 这里以前只闸了「人物册」，世界概述照画不误——于是人在主世界，
            // 面板却在剖析「江海市的病灶与走向」，看着就像系统认错了世界。
            // 判定和显示必须是同一个开关，这一页现在整块跟着 zone 走。
            // ============================================================
            const _radarOn = zoneMode() === 'inst';
            try {
              const _stTxt = hostDoc.getElementById('st-wh-radar-state-txt');
              if (_stTxt) {
                const _z = ensureZone();
                _stTxt.textContent = _radarOn
                  ? ('当前判定：副本《' + _z.world + '》' + (_z.since >= 0 ? (' · 第 ' + _z.since + ' 楼定的') : '') + ' · v' + VER)
                  : ('当前判定：主世界 · v' + VER);
              }
              // 主世界：整块灰掉、点不了、内容清空。不是"藏起来"，是"这块现在没有意义"。
              const _body = hostDoc.getElementById('st-wh-radar-body');
              const _dorm = hostDoc.getElementById('st-wh-radar-dormant');
              if (_body) {
                _body.style.display = '';
                if (_radarOn) _body.classList.remove('st-wh-radar-off');
                else _body.classList.add('st-wh-radar-off');
              }
              if (_dorm) _dorm.style.display = _radarOn ? 'none' : 'block';
              const _cnt0 = hostDoc.getElementById('st-wh-npc-count');
              if (_cnt0 && !_radarOn) _cnt0.textContent = '主世界 · 雷达休眠';
              if (!_radarOn) {
                ['st-wh-lore-world', 'st-wh-lore-fault', 'st-wh-lore-end', 'st-wh-lore-brief'].forEach(function (id) {
                  const el = hostDoc.getElementById(id);
                  if (el) el.textContent = '—';
                });
                const _nl = hostDoc.getElementById('st-wh-npc-list');
                if (_nl) _nl.innerHTML = '';
                const _mm = hostDoc.getElementById('st-wh-npc-map');
                if (_mm) _mm.innerHTML = '';
              }
            } catch (e) {}

            // 世界概述（靠 LORE 行驱动；玩家锁过就以玩家为准）
            const setLore = function (id, v) {
              const el = hostDoc.getElementById(id);
              if (el) el.textContent = v || '—';
            };
            const lore = p.lore || {};
            // 主世界不显示任何世界概述：这一块本来就只对副本成立
            const _loreOn = zoneMode() === 'inst';
            setLore('st-wh-lore-world', _loreOn ? (lore.world || '还没有世界档案。进副本后由 001 交代。') : '—');
            setLore('st-wh-lore-fault', _loreOn ? lore.fault : '');
            setLore('st-wh-lore-end', _loreOn ? lore.end : '');
            const loreBrief = hostDoc.getElementById('st-wh-lore-brief');
            if (loreBrief) {
              const w = (_loreOn ? String(lore.world || '') : '').replace(/\s+/g, '');
              loreBrief.textContent = w ? (w.slice(0, 14) + (w.length > 14 ? '…' : '')) : '未建立';
            }
            const loreEditBtn = hostDoc.getElementById('st-wh-lore-edit');
            if (loreEditBtn) loreEditBtn.textContent = (appState.flags && appState.flags.loreLocked) ? '🔒 已锁定' : '✎ 编辑';

            // 人物雷达
            const npcBox = hostDoc.getElementById('st-wh-npc-list');
            const mapBox = hostDoc.getElementById('st-wh-npc-map');
            // 渲染前再归一化一遍 tag：老存档的旧档位名不用等下一轮就该对上。
            // 名册只在副本里开。没进副本世界，这张册子就没有意义——
            // 主世界不该有人被收进来，收了也不给看。
            const _inInstance = zoneMode() === 'inst';
            const list = (npcBox || mapBox) && _inInstance
              ? (Array.isArray(p.npcList) ? p.npcList.map(sanitizeNpc).filter(function (n) {
                  if (!n || !n.name || !String(n.tag || '').trim()) return false;
                  // 登场一个，名册才多一个。没登场的人不进册子，一张卡也不留。
                  return String(n.met) !== '0';
                }) : [])
              : [];
            const goneRe = /离场|离开|失联|死亡|已故|不在|失踪/;
            const gpsOn = !!(appState.flags && appState.flags.gps);
            if (npcBox) {
              if (!list.length) {
                if (!_inInstance) {
                  npcBox.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">名册还没开。进了副本世界才会开启。</div>';
                  if (mapBox) mapBox.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">还没进副本，地图不显示人。</div>';
                } else {
                  npcBox.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">册子还是空的。等这一程里出现第一个值得记住的人。</div>';
                  if (mapBox) mapBox.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">地图上还没有人。</div>';
                }
              } else {
                const lockTip = hostDoc.getElementById('st-wh-npc-lock-tip');
                if (lockTip) lockTip.style.display = gpsOn ? 'none' : 'block';

                // 排序：伪主角永远第一，然后原主角、char，最后看在场
                const rankOf = function (n) {
                  const t = String(n.tag || '');
                  if (t.indexOf('伪') >= 0) return 0;
                  if (t.indexOf('原主角') >= 0) return 1;
                  if (t.indexOf('char') >= 0 || t.indexOf('搭档') >= 0) return 2;
                  return 3;
                };
                // 只有伪主角没有好感条：他是要被压下去的人。其余人一律有好感条，不再分档。
                const hasAff = function (n) {
                  return String(n.tag || '').indexOf('伪') < 0;
                };
                const affOf = function (n) {
                  const shown = appState.affinityShown && appState.affinityShown[n.name];
                  if (typeof shown === 'number') return shown;
                  const v = parseInt(n.affinity, 10);
                  return isNaN(v) ? 0 : Math.max(0, Math.min(100, v));
                };
                const affTier = function (v) {
                  if (v >= 75) return '交心';
                  if (v >= 50) return '靠近';
                  if (v >= 25) return '相识';
                  return '陌生';
                };
                const badges = function (n) {
                  const t = String(n.tag || '');
                  let h = '';
                  if (t.indexOf('伪') >= 0) h += '<span class="st-wh-tagbadge fake">⚠ 伪气运之子</span>';
                  else if (t.indexOf('原主角') >= 0) h += '<span class="st-wh-tagbadge orig">原主角</span>';
                  else if (t.indexOf('char') >= 0 || t.indexOf('搭档') >= 0) h += '<span class="st-wh-tagbadge ch">搭档</span>';
                  // 可攻略是乙女向的前提，人人都有；只有伪主角没有，他是要被压下去的那个。
                  if (String(t).indexOf('伪') < 0) h += '<span class="st-wh-tagbadge like">💗 可攻略</span>';
                  return h;
                };
                const affHtml = function (n) {
                  if (!hasAff(n)) return '';
                  const v = affOf(n);
                  return '<div class="st-wh-aff">' +
                    '<div class="st-wh-aff-bar"><i style="width:' + v + '%;"></i></div>' +
                    '<span class="st-wh-aff-num">' + v + '</span>' +
                    '<span class="st-wh-aff-tier">' + affTier(v) + '</span></div>';
                };
                const sorted = list.slice().sort(function (a, b) {
                  const d = rankOf(a) - rankOf(b);
                  if (d !== 0) return d;
                  return (goneRe.test(String(a.state || '')) ? 1 : 0) - (goneRe.test(String(b.state || '')) ? 1 : 0);
                });
                const cardHtml = function (n, i2) {
                  const st = String(n.state || '在场');
                  const gone = goneRe.test(st);
                  const dead = /死亡|已故|殒/.test(st);
                  const rel = String(n.attitude || n.relation || '');
                  let relCls = 'rel-mid', relWord = '中立';
                  if (/敌|仇|恨|杀意|对立|算计|利用|提防你|想杀/.test(rel)) { relCls = 'rel-bad'; relWord = '敌对'; }
                  else if (/警惕|冷淡|怀疑|戒备|存疑|疏离|提防|观望|观察|试探|躲着/.test(rel)) { relCls = 'rel-warn'; relWord = '警惕'; }
                  else if (/亲近|友好|信任|信赖|亲密|仰慕|喜欢|爱慕|深厚|相依|托付|护着/.test(rel)) { relCls = 'rel-good'; relWord = '亲近'; }
                  const t = String(n.tag || '');
                  const isFake = t.indexOf('伪') >= 0;
                  const av = (appState.avatars && appState.avatars[n.name]) || '';
                  const avaInner = av
                    ? (/^https?:|^data:/.test(av) ? '<img src="' + esc(av) + '" alt="" />' : esc(av))
                    : esc(String(n.name || '?').slice(0, 1));
                  const deep = gpsOn
                    ? ('<div class="st-wh-npc-axis">' +
                        (n.persona ? '<div class="st-wh-npc-arow"><b>脾性</b><span>' + esc(n.persona) + '</span></div>' : '') +
                        (n.want ? '<div class="st-wh-npc-arow"><b>想要</b><span>' + esc(n.want) + '</span></div>' : '') +
                        (n.attitude ? '<div class="st-wh-npc-arow"><b>对你</b><span>' + esc(n.attitude) + '</span></div>' : '') +
                        (n.plan ? '<div class="st-wh-npc-arow"><b>接下来</b><span>' + esc(n.plan) + '</span></div>' : '') +
                        (n.secret ? '<div class="st-wh-npc-arow"><b>暗处</b><span>' + esc(n.secret) + '</span></div>' : '') +
                      '</div>' +
                      '<div class="st-wh-npc-foot">' +
                        '<div class="st-wh-npc-loc">📍 ' + esc(n.location || '行踪不明') +
                        ' <span class="' + (gone ? 'st-wh-npc-gone' : 'st-wh-npc-here') + '">' + esc(gone ? '不在场·' + st : '在场') + '</span></div>' +
                        (n.note ? '<div class="st-wh-npc-note">' + esc(n.note) + '</div>' : '') +
                      '</div>')
                    : ('<div class="st-wh-npc-foot"><div class="st-wh-npc-loc">📍 ??? ' +
                        '<span class="' + (gone ? 'st-wh-npc-gone' : 'st-wh-npc-here') + '">' + esc(st) + '</span>' +
                        ' <span style="color:var(--wh-brown-mid);">· 方位与动向未解锁</span></div></div>');
                  return '<details class="st-wh-npc-card2' + (isFake ? ' isfake' : '') + (hasAff(n) ? ' islike' : '') + (gone ? ' gone' : '') + '" id="st-wh-npc-' + i2 + '">' +
                    '<summary>' +
                      '<button type="button" class="st-wh-npc-ava" data-ava="' + esc(n.name || '') + '" title="点一下换头像或头像框">' + avaInner + frameHtml(n.name) + '</button>' +
                      '<div class="st-wh-npc-smain">' +
                        '<div class="st-wh-npc-head">' +
                          '<span class="st-wh-npc-name' + (dead ? ' dead' : '') + '">' + esc(n.name || '未知') + '</span>' +
                          (gpsOn ? '<span class="st-wh-npc-rel ' + relCls + '">' + relWord + '</span>' : '') +
                        '</div>' +
                        (gpsOn
                          ? ('<div class="st-wh-npc-role">' + esc(n.role || '身份不明') +
                              ' <span class="' + (gone ? 'st-wh-npc-gone' : 'st-wh-npc-here') + '">' + esc(gone ? '不在场' : '在场') + '</span></div>' +
                              '<div class="st-wh-npc-badges">' + badges(n) + '</div>' +
                              affHtml(n))
                          : ('<div class="st-wh-npc-badges">' + badges(n) + '</div>' +
                              '<div class="st-wh-npc-locked-tip">其余信息未解锁</div>')) +
                      '</div>' +
                      '<button type="button" class="st-wh-npc-edit" data-edit="' + esc(n.name || '') + '" title="编辑这个人">✎</button>' +
                      '<span class="st-wh-npc-more">▾</span>' +
                    '</summary>' +
                    '<div class="st-wh-npc-body">' + deep + '</div>' +
                  '</details>';
                };
                npcBox.innerHTML = sorted.map(cardHtml).join('');
                npcBox.querySelectorAll('[data-ava]').forEach(function (b) {
                  b.onclick = function (ev) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    openAvatarPicker(b.getAttribute('data-ava'));
                  };
                });
                npcBox.querySelectorAll('[data-edit]').forEach(function (b) {
                  b.onclick = function (ev) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    openNpcEditor(b.getAttribute('data-edit'));
                  };
                });

                // ---- 场域小地图：按 lore.zones 分块，同场多人叠成 +N ----
                if (mapBox) {
                  const zones = (p.lore && Array.isArray(p.lore.zones)) ? p.lore.zones.slice() : [];
                  if (!zones.length) {
                    mapBox.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">这个世界还没画出地图。等副 API 记下第一版场域就有了，先看列表。</div>';
                  } else {
                    const byZone = {};
                    zones.forEach(function (z) { byZone[z] = []; });
                    const others = [];
                    sorted.forEach(function (n) {
                      const z = String(n.zone || '').trim();
                      if (z && byZone[z]) byZone[z].push(n); else others.push(n);
                    });
                    const dot = function (n, idx) {
                      const av = (appState.avatars && appState.avatars[n.name]) || '';
                      const inner = av ? (/^https?:|^data:/.test(av) ? '<img src="' + esc(av) + '" alt="" />' : esc(av)) : esc(String(n.name || '?').slice(0, 1));
                      const t = String(n.tag || '');
                      const cls = (t.indexOf('伪') >= 0 ? ' isfake' : '') + (hasAff(n) ? ' islike' : '') + (goneRe.test(String(n.state || '')) ? ' gone' : '');
                      return '<button type="button" class="st-wh-zdot' + cls + '" data-jump="' + idx + '" title="' + esc(n.name || '') + '">' + inner +
                        '<span class="st-wh-zdot-name">' + esc(String(n.name || '').slice(0, 4)) + '</span></button>';
                    };
                    let h = '<div class="st-wh-zmap">';
                    zones.forEach(function (z) {
                      const arr = byZone[z];
                      h += '<div class="st-wh-zone' + (arr.length ? ' has' : '') + '">' +
                        '<div class="st-wh-zone-name">' + esc(z) + '</div>' +
                        '<div class="st-wh-zone-dots">';
                      if (!arr.length) h += '<span class="st-wh-zone-empty">—</span>';
                      else {
                        arr.slice(0, 3).forEach(function (n) {
                          const realIdx = sorted.indexOf(n);
                          h += dot(n, realIdx);
                        });
                        if (arr.length > 3) h += '<span class="st-wh-zone-more">+' + (arr.length - 3) + '</span>';
                      }
                      h += '</div></div>';
                    });
                    if (others.length) {
                      h += '<div class="st-wh-zone has"><div class="st-wh-zone-name">不明</div><div class="st-wh-zone-dots">';
                      others.slice(0, 3).forEach(function (n) { h += dot(n, sorted.indexOf(n)); });
                      if (others.length > 3) h += '<span class="st-wh-zone-more">+' + (others.length - 3) + '</span>';
                      h += '</div></div>';
                    }
                    h += '</div><div class="st-wh-hint" style="text-align:left;font-size:11px;">红圈是伪气运之子，金圈是可攻略。点一个人看他的卡片。</div>';
                    mapBox.innerHTML = h;
                    mapBox.querySelectorAll('[data-jump]').forEach(function (b) {
                      b.onclick = function () {
                        const idx = b.getAttribute('data-jump');
                        setNpcView('list');
                        setTimeout(function () {
                          const el = hostDoc.getElementById('st-wh-npc-' + idx);
                          if (el) { el.open = true; try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} }
                        }, 60);
                      };
                    });
                  }
                }
              }
              const cntEl = hostDoc.getElementById('st-wh-npc-count');
              if (cntEl && _radarOn) {
                const onCnt = list.filter(function (n) { return !goneRe.test(String(n.state || '')); }).length;
                cntEl.textContent = '同场 ' + onCnt + ' 人 · 共 ' + list.length + ' 人';
              }
              try { applyNpcView(); } catch (e) {}
            }

            // 商城：常驻／限时两页切换，一次只摊开一组
            try {
              const permBox = hostDoc.getElementById('st-wh-shop-perm');
              const saleWrap0 = hostDoc.getElementById('st-wh-shop-sale');
              const tabs = hostDoc.querySelectorAll('#st-wh-pane-shop [data-shop-tab]');
              let tab = (appState.ui && appState.ui.shopTab) === 'sale' ? 'sale' : 'perm';
              const paintTab = function () {
                if (permBox) permBox.style.display = tab === 'perm' ? '' : 'none';
                if (saleWrap0) saleWrap0.style.display = tab === 'sale' ? '' : 'none';
                tabs.forEach(function (b) {
                  const on = b.getAttribute('data-shop-tab') === tab;
                  b.classList.toggle('on', on);
                });
              };
              tabs.forEach(function (b) {
                b.onclick = function () {
                  tab = b.getAttribute('data-shop-tab') === 'sale' ? 'sale' : 'perm';
                  if (!appState.ui) appState.ui = {};
                  appState.ui.shopTab = tab;
                  saveState();
                  paintTab();
                };
              });
              paintTab();
            } catch (e) {}

            // 商城：支持“静默买进背包”与“当场买并触发AI演绎”
            const sysShopBox = hostDoc.getElementById('st-wh-shop-system');
            if (sysShopBox) {
              const _ownedOf = function (item) {
                const k = item && (item.unlock || item.once);
                return !!(k && appState.flags && appState.flags[k]);
              };
              // 还能买的在上，买过就没了的压到底；折叠与否不影响这个顺序
              const _shopOrder = SYSTEM_SHOP.map(function (it, i) { return i; })
                .sort(function (a, b) {
                  const oa = _ownedOf(SYSTEM_SHOP[a]) ? 1 : 0, ob = _ownedOf(SYSTEM_SHOP[b]) ? 1 : 0;
                  return oa - ob || a - b;
                });
              sysShopBox.innerHTML = _shopOrder.map(function (si) {
                const item = SYSTEM_SHOP[si];
                const owned = _ownedOf(item);
                let btns = '';
                if (item.box) {
                  btns = '<button type="button" class="st-wh-mini-btn box" data-open-box="' + si + '">拆一个（' + item.price + '星币）</button>';
                } else if (owned) {
                  btns = '<button type="button" class="st-wh-mini-btn gray" disabled>' + (item.once ? '已拥有' : '已开通') + '</button>' +
                    (item.once && appState.flags && appState.flags[item.once + 'On'] === false
                      ? '<button type="button" class="st-wh-mini-btn" data-toggle-once="' + si + '">戴上</button>'
                      : (item.once ? '<button type="button" class="st-wh-mini-btn" data-toggle-once="' + si + '">取下</button>' : ''));
                } else if (item.unlock || item.once) {
                  btns = '<button type="button" class="st-wh-mini-btn amber" data-unlock="' + si + '">付 ' + item.price + ' 星币' + (item.once ? '买断' : '开通') + '</button>';
                } else {
                  btns = '<button type="button" class="st-wh-mini-btn" data-buy-bag="' + si + '">买进行囊</button>' +
                    '<button type="button" class="st-wh-mini-btn amber" data-buy-now="' + si + '">购买并立即触发</button>';
                }
                return '<div class="st-wh-item-btn" style="cursor:default;' + (owned ? 'opacity:.55;' : '') + '">' +
                  '<strong>' + item.icon + ' ' + esc(item.name) + '（' + item.price + '星币）</strong>' +
                  '<span class="tag">' + esc(item.desc) + '</span>' +
                  '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;">' + btns +
                  '</div></div>';
              }).join('');
              sysShopBox.querySelectorAll('[data-toggle-once]').forEach(function (btn) {
                btn.onclick = function () {
                  const it = SYSTEM_SHOP[Number(btn.getAttribute('data-toggle-once'))];
                  if (!it || !it.once) return;
                  const on = appState.flags[it.once + 'On'] !== false;
                  appState.flags[it.once + 'On'] = !on;
                  // 光环戴不戴，直接决定你头上挂不挂那个框；换成别的框也不会再叠上去
                  if (it.once === 'halo') setFrameOf('__me__', on ? '' : 'halo');
                  saveState(); renderAllViews();
                  showToast(on ? ('已取下 ' + it.name) : ('已戴上 ' + it.name));
                };
              });
              sysShopBox.querySelectorAll('[data-buy-bag]').forEach(function (btn) {
                btn.onclick = function () {
                  const it = SYSTEM_SHOP[Number(btn.getAttribute('data-buy-bag'))];
                  if (it) buyLocal(it.name, it.price, -1, false);
                };
              });
              sysShopBox.querySelectorAll('[data-buy-now]').forEach(function (btn) {
                btn.onclick = function () {
                  const it = SYSTEM_SHOP[Number(btn.getAttribute('data-buy-now'))];
                  if (it) buyLocal(it.name, it.price, -1, true);
                };
              });
              sysShopBox.querySelectorAll('[data-open-box]').forEach(function (btn) {
                btn.onclick = function () { openBlindBox(); };
              });
              sysShopBox.querySelectorAll('[data-unlock]').forEach(function (btn) {
                btn.onclick = function () { buyUnlock(SYSTEM_SHOP[Number(btn.getAttribute('data-unlock'))]); };
              });
            }

            const saleBox = hostDoc.getElementById('st-wh-shop-sale');
            if (saleBox) {
              saleBox.innerHTML = p.sale.length
                ? '<div class="st-wh-grid">' + p.sale.map(function (x, i) { return i; })
                  .sort(function (a, b) { return (saleExpired(p.sale[a]) ? 1 : 0) - (saleExpired(p.sale[b]) ? 1 : 0) || a - b; })
                  .map(function (i) {
                  const x = p.sale[i];
                  const gone = saleExpired(x);
                  return '<button type="button" class="st-wh-item-btn" data-sale="' + i + '"' + (gone ? ' style="opacity:.5;"' : '') + '>' +
                    '<strong>⌛ ' + esc(x.name) + '（' + esc(x.price || '?') + '星币）</strong>' +
                    '<span class="tag">' + esc(x.desc || '') + '</span>' +
                    '<span class="tag">' + (gone ? '已下架' : saleLabel(x)) + '</span>' +
                    '<span class="tag buy-hint">' + (gone ? '过期了' : '点击买进行囊') + '</span></button>';
                }).join('') + '</div><div class="st-wh-hint" style="margin-top:6px;">限时商品只有上架时间限制，买到手就是你的，不会过期。</div>'
                : '<div class="st-wh-card" style="color:var(--wh-text2);">货架空了。再推进一段，皮埃尔会按你眼下的处境补上一两件，也可能只是一样没什么用但很好吃的东西。</div>';
              saleBox.querySelectorAll('[data-sale]').forEach(function (btn) {
                btn.onclick = function () {
                  const si = Number(btn.getAttribute('data-sale'));
                  const it = p.sale[si];
                  if (!it) return;
                  if (saleExpired(it)) {
                    p.sale.splice(si, 1);
                    saveState();
                    renderAllViews();
                    showToast('⌛ 这件已经下架了，来晚了');
                    return;
                  }
                  buyLocal(it.name, it.price, si, false);
                };
              });
            }

            // 行囊
            const bagBox = hostDoc.getElementById('st-wh-bag-slots');
            const bagPreview = hostDoc.getElementById('st-wh-bag-preview');
            const bagEditInput = hostDoc.getElementById('st-wh-bag-edit-input');
            if (bagBox) {
              bagBox.innerHTML = p.bag.map(function (item, idx) {
                const numStr = String(idx + 1).padStart(2, '0');
                const isEmpty = !item || item === '空置格';
                const isKey = !isEmpty && isKeyPropItem(item);
                return '<div class="st-wh-bag-slot ' + (selectedBagIndex === idx ? 'selected' : '') + (isKey ? ' limited' : '') + '" data-bidx="' + idx + '">' +
                  '<span style="font-size:10px;color:var(--wh-text);">[' + numStr + ']' + (isKey ? ' ⭐关键' : '') + '</span>' +
                  '<span style="color:' + (isEmpty ? 'var(--wh-text2)' : 'var(--wh-ink2)') + ';">' + esc(isEmpty ? '空置格' : item) + '</span></div>';
              }).join('');
              bagBox.querySelectorAll('.st-wh-bag-slot').forEach(function (slot) {
                slot.onclick = function () {
                  selectedBagIndex = Number(slot.getAttribute('data-bidx'));
                  renderAllViews();
                };
              });
            }
            const curBagItem = p.bag[selectedBagIndex] || '空置格';
            if (bagEditInput && hostDoc.activeElement !== bagEditInput) bagEditInput.value = curBagItem;
            if (bagPreview && hostDoc.activeElement !== bagPreview) {
              bagPreview.value = (curBagItem === '空置格')
                ? '[查看行囊]\n[来源]: 行囊第 ' + (selectedBagIndex + 1) + ' 格'
                : '[使用道具]\n[名称]: ' + curBagItem + '\n[来源]: 行囊第 ' + (selectedBagIndex + 1) + ' 格\n[要演]: 这个道具用下去的效果与周围人的反应';
            }

            // 系统 001
            const persona = p.sys && p.sys.persona ? p.sys.persona : '毒舌';
            setTxt('st-wh-sys-persona', persona);
            const personaObj = PERSONAS.find(function (x) { return x.name === persona; }) || PERSONAS[3];
            setTxt('st-wh-sys-line', personaObj.line);
            setTxt('st-wh-persona-brief', persona);

            // 001 头像（也走通用头像器）
            const sysAva = hostDoc.getElementById('st-wh-sys-avatar');
            if (sysAva) {
              const av = avatarOf('001');
              if (av && /^https?:|^data:/.test(av)) sysAva.innerHTML = '<img src="' + esc(av) + '" alt="" />' + frameHtml('001');
              else sysAva.innerHTML = esc(av || '01') + frameHtml('001');
              sysAva.onclick = function () { openAvatarPicker('001'); };
            }
            const personaList = hostDoc.getElementById('st-wh-persona-list');
            if (personaList) {
              personaList.innerHTML = PERSONAS.map(function (x) {
                return '<button type="button" class="st-wh-item-btn ' + (persona === x.name ? 'selected' : '') + '" data-persona="' + x.name + '"><strong>' + x.name + '</strong><span class="tag">' + esc(x.line) + '</span></button>';
              }).join('');
              personaList.querySelectorAll('[data-persona]').forEach(function (btn) {
                btn.onclick = function () {
                  const nextPersona = btn.getAttribute('data-persona');
                  p.sys = Object.assign({}, p.sys || {}, { code: '001', persona: nextPersona, personaLocked: 1 });
                  try { injectPersona(); } catch (e) {}
                  saveState();
                  renderAllViews();
                  showToast('🤖 001 已切换为「' + nextPersona + '」口吻');
                };
              });
            }

            renderApiList();
          }

          // ============================================================
          // v0.3.0 局内论坛
          // ============================================================
          function forumState() {
            if (!appState.forum || typeof appState.forum !== 'object') appState.forum = { posts: [], buzz: 0 };
            if (!Array.isArray(appState.forum.posts)) appState.forum.posts = [];
            if (!appState.forum.nextId) appState.forum.nextId = 1;
            // 老存档里的帖子没有 id，会导致「点不开」——顺手补上
            appState.forum.posts.forEach(function (p) {
              if (!p || typeof p !== 'object') return;
              if (typeof p.id !== 'number' || isNaN(p.id)) p.id = appState.forum.nextId++;
              if (!Array.isArray(p.replies)) p.replies = [];
            });
            return appState.forum;
          }

          // 轰动度：通关与完成支线累加，决定论坛里会不会有人议论你
          function forumBuzz() {
            const p = appState.player || {};
            const doneSubs = (p.subs || []).filter(function (x) { return /已完成/.test(String(x.status || '')); }).length;
            const cleared = (p.cleared || []).length;
            return cleared * 40 + doneSubs * 8;
          }

          function forumCtx() {
            const p = appState.player || {};
            const subs = (p.subs || []).filter(function (x) { return !x.stale && !/已完成|已过期/.test(String(x.status || '')); });
            const lines = [];
            lines.push('世界：' + (p.world || '未进入副本'));
            lines.push('身份：' + (p.userMask || '未知'));
            lines.push('场景：' + (p.scene || '—'));
            lines.push('第 ' + (p.round || 0) + ' 轮');
            if (!isPlaceholder(p.mainQuestTitle)) lines.push('主线：' + p.mainQuestTitle + '（气运 ' + (p.mainQuestProgress || 0) + '/100）');
            if (subs.length) lines.push('手头支线：' + subs.map(function (x) { return x.desc; }).join('；'));
            const npcs = (p.npcList || []).slice(0, 4).map(function (n) { return n.name + '(' + (n.role || '') + ')'; });
            if (npcs.length) lines.push('相关人物：' + npcs.join('、'));
            lines.push('轰动度：' + forumBuzz());
            return lines.join('\n');
          }

          // 论坛刷新锁（之前被误删过，导致点刷新直接抛 ReferenceError、看着像毫无反应）
          let _forumBusy = false;

          const FORUM_TOPICS = ['求组队', '找道具', '避雷某个副本', '招募同路人', '吐槽系统抠门', '晒战绩', '问路', '打听某个 NPC 的底细', '自嘲翻车', '求情报', '求代购', '发牢骚'];
          const FORUM_WORLDS = ['民国谍战', '西幻魔幻', '仙侠修真', '丧尸末日', '校园日常', '赛博都市', '灵异怪谈', '宫廷宅斗', '星际殖民', '武侠江湖', '都市异能', '恐怖游乐园', '克苏鲁', '蒸汽朋克', '末世废土', '古代宫廷'];

          function pickSome(arr, n) {
            const pool = arr.slice(), out = [];
            while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
            return out;
          }

          const FORUM_SYS = '你是「快穿局内部论坛」的发帖引擎。论坛成员是被派往不同世界做任务的宿主——一个世界只有一个人，彼此不在同一个世界，只能靠这个论坛交换消息。语气像贴吧+微博：口语、爱吐槽、爱爆料、常有标题党和缩写。\n'
            + '硬性要求：\n'
            + '1. 绝大多数帖子与「我」无关——别的世界的八卦、求助、避雷、换道具、纯灌水。\n'
            + '2. 既然不在同一个世界，禁止出现「帮我带句话给某地某人」「替我去某处跑一趟」这种同世界跑腿委托。悬赏只可能是跨世界情报交换：问某个副本的规矩、人物、地形，求经验，换道具，或者买情报。\n'
            + '3. 只有当「轰动度」不低于 40 时，才允许最多一条帖子提到玩家，形式是指名 @玩家名字（用户消息里会给），并且只能是模糊的二手转述，不许知道玩家真实身份。\n'
            + '4. 每条帖子 1 个标签，从「爆料 / 求助 / 避雷 / 悬赏 / 灌水 / 招人」里选。\n'
            + '5. 顺便给 2 到 4 条名册变动（别的宿主这一轮赚了或赔了星币），用来驱动排行榜。只写真实存在的编号。\n'
            + '6. 只输出 JSON，不要解释。格式：\n'
            + '{"posts":[{"author":"037 宿主","title":"标题","body":"正文两三句","tag":"悬赏","likes":12,"replies":[{"a":"昵称","t":"一句话"}]}],"shifts":[{"id":"037","delta":120,"why":"在民国副本捞了一笔"}]}\n'
            + '7. 作者池：论坛里绝大多数是没名没姓的散人。每批都要现编新面孔，格式是「三位编号 + 一个外号」，例如「147 咸鱼」「302 铁皮罐头」「688 睡不醒」。编号在 100 到 999 之间随机取，同一批里不许撞号。外号要像真网名，带点人味和毛病，别一律叫「某某宿主」。\n'
            + '8. 每批最多 1 到 2 条来自固定熟面孔（用户消息里会给在册名册），其余全部是新编的散人。上一批出现过的名字不要再用。\n'
            + '9. 一次给 4 到 6 条帖子，每条正文最多两句、每帖最多两条评论；宁可少写一条，也不要写到一半断掉。\n'
            + '10. 反雷同（这条最容易犯）：用户消息里会列出上一批的题材和名字。这一批的题材必须明显不同，尤其禁止再写「避雷某个古早虐恋本」「男主黑化关地下室」「攻略度卡在 99%」这一整套模板，也禁止换个编号（G-09 变 D-409）就当新帖。名字一个都不许和上一批重复，点赞数也不许照抄。\n'
            + '11. 标签要分散：同一标签最多 2 条，别一水儿全是避雷或求助。\n'
            + '12. 至少一半的帖子要发生在玩家没去过的世界——论坛是跨世界的，别都围着当前副本转。点赞数在 3 到 260 之间随手取，别每条都一样。';

          function forumParse(txt) {
            const raw = extractJson(txt) || txt;
            let obj = null;
            try { obj = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { obj = null; }
            if (!obj || !Array.isArray(obj.posts)) return { posts: [], shifts: [] };
            const posts = obj.posts.filter(function (x) { return x && x.title; }).map(function (x) {
              return {
                title: String(x.title).slice(0, 40),
                body: String(x.body || '').slice(0, 300),
                tag: String(x.tag || '灌水').slice(0, 6),
                author: String(x.author || '匿名').slice(0, 14),
                likes: parseInt(x.likes, 10) || Math.floor(Math.random() * 40),
                replies: Array.isArray(x.replies) ? x.replies.filter(function (r) { return r && r.t; }).slice(0, 40).map(function (r) {
                  return { a: String(r.a || '匿名').slice(0, 14), t: String(r.t).slice(0, 160) };
                }) : [],
                mine: false,
                atMe: false,
                time: Date.now()
              };
            });
            const _fs = forumState();
            posts.forEach(function (p) { p.id = _fs.nextId++; });
            const myName = String((appState.player && appState.player.name) || getNames().user || '').trim();
            if (myName) {
              posts.forEach(function (p) {
                if (p.title.indexOf('@' + myName) >= 0 || p.body.indexOf('@' + myName) >= 0) p.atMe = true;
              });
            }
            const shifts = Array.isArray(obj.shifts) ? obj.shifts.filter(function (s) { return s && s.id; }).slice(0, 4).map(function (s) {
              return { id: String(s.id).replace(/[^0-9A-Za-z]/g, '').slice(0, 4), delta: parseInt(s.delta, 10) || 0, why: String(s.why || '').slice(0, 24) };
            }) : [];
            return { posts: posts, shifts: shifts };
          }

          // 一批新帖入册：编号、去重、封顶。刷新、重试都走这一条路。
          function forumAddPosts(posts) {
            const st = forumState();
            const seen = {};
            (st.posts || []).forEach(function (p) {
              if (p && p.title) seen[String(p.author || '') + '|' + String(p.title)] = 1;
            });
            const add = [];
            (posts || []).forEach(function (p) {
              if (!p || !p.title) return;
              const key = String(p.author || '') + '|' + String(p.title);
              if (seen[key]) return;    // 同一批里重复的、和已有帖子撞车的，丢掉
              seen[key] = 1;
              if (typeof p.id !== 'number' || isNaN(p.id)) p.id = st.nextId++;
              p.time = p.time || Date.now();
              add.push(p);
            });
            if (!add.length) return 0;
            st.posts = add.concat(st.posts).slice(0, 40);
            saveState();
            return add.length;
          }

          function forumRefresh(manual) {
            const st = forumState();
            const btn = hostDoc.getElementById('st-wh-forum-refresh');
            const list = hostDoc.getElementById('st-wh-forum-list');
            const setBtn = function (busy) {
              if (!btn) return;
              btn.disabled = !!busy;
              btn.textContent = busy ? '刷新中…' : '↻ 刷新版面';
              btn.style.opacity = busy ? '.6' : '';
            };
            const say = function (msg) {
              if (!list) return;
              const box = hostDoc.createElement('div');
              box.className = 'st-wh-forum-err';
              box.textContent = msg;
              list.insertBefore(box, list.firstChild);
            };

            if (_forumBusy) { showToast('论坛正在刷新，稍等'); return; }

            // 没配副 API 就别装作在刷新，直接把话说清楚
            const cfg = (function () { try { return getActiveApi(); } catch (e) { return null; } })();
            if (!cfg || !cfg.base || !cfg.key || !cfg.model) {
              say('副 API 还没配好，论坛拉不到帖子。去「设置」页填好渠道、密钥和模型，再回来点刷新。');
              showToast('副 API 未配置');
              return;
            }

            if (manual) showToast('↻ 正在刷版面…');
            _forumBusy = true;
            setBtn(true);
            const unlock = function () { _forumBusy = false; setBtn(false); };
            const guard = setTimeout(function () { if (_forumBusy) { unlock(); say('这次等太久了，副 API 没回话，再点一次试试。'); } }, 45000);

            const myName = String((appState.player && appState.player.name) || getNames().user || '').trim() || '我';
            // 熟面孔也要轮着来：随机抽 6 个，且避开上一批已经露过面的
            const _usedNick = (st.posts || []).slice(0, 8).map(function (pp) {
              return pp ? String(pp.author || '').replace(/^\d+\s*/, '').trim() : '';
            });
            const _pool = rosterState().filter(function (x) { return _usedNick.indexOf(x.name) < 0; })
              .map(function (x) { return x.id + ' ' + x.name; });
            const rosterLine = '在册熟面孔（每批最多用 1~2 个，其余自己编新散人）：' + pickSome(_pool, 6).join('、');
            const _recent = [], _tops = [], _likes = [];
            (st.posts || []).slice(0, 12).forEach(function (pp) {
              if (!pp) return;
              // 外号单独拆出来，光换编号不换外号也算重复
              const nick = String(pp.author || '').replace(/^\d+\s*/, '').trim();
              if (nick && _recent.indexOf(nick) < 0) _recent.push(nick);
              if (pp.likes) _likes.push(pp.likes);
            });
            (st.posts || []).slice(0, 6).forEach(function (pp) {
              if (!pp) return;
              const t = String(pp.tag || '') + '·' + String(pp.title || '').replace(/^【[^】]*】/, '').slice(0, 12);
              if (_tops.indexOf(t) < 0) _tops.push(t);
            });
            const recentLine = _recent.length
              ? ('上一批出现过的外号，这批一个都不许再用（换编号也不行）：' + _recent.join('、'))
              : '（还没有历史帖子，随便编）';
            const titleLine = _tops.length
              ? ('上一批的题材，这批必须换掉，别换个编号就重发：' + _tops.join(' / '))
              : '';
            const likeLine = _likes.length ? ('上一批用过这些点赞数，别照抄：' + _likes.join('、')) : '';
            const dirLine = '本批优先覆盖这些方向：' + pickSome(FORUM_TOPICS, 4).join('、') +
              '；可涉及这些世界：' + pickSome(FORUM_WORLDS, 4).join('、') + '。' +
              '（本轮编号 ' + Math.floor(Math.random() * 900000 + 100000) + '，只用于打散，不要写进帖子。）';

            callSecondaryAPI([
              { role: 'system', content: FORUM_SYS },
              { role: 'user', content: '当前局内环境：\n' + forumCtx() + '\n我的名字（指名时用 @' + myName + '）：' + myName + '\n轰动度：' + forumBuzz() + '\n' + rosterLine + '\n' + recentLine + '\n' + titleLine + '\n' + likeLine + '\n' + dirLine + '\n\n请生成新一批帖子与名册变动 JSON。' }
            ], 3200).then(function (txt) {
              const parsed = forumParse(txt);
              const posts = parsed.posts || [];
              const shifts = parsed.shifts || [];
              // 副 API 的输出被 max_tokens 截断过：可能只剩一条，甚至一条都没补回来。
              // 以前这里直接「再点一次」，玩家看到的就是「第一次什么都没有，第二次只出来一条」。
              // 现在面板自己用精简版再要一次，不要玩家当人肉重试器。
              if (posts.length >= 3) return { posts: posts, shifts: shifts, retried: false };
              return callSecondaryAPI([
                { role: 'system', content: '只输出 JSON，不要解释。格式：{"posts":[{"author":"302 铁皮罐头","title":"标题","body":"一句正文","tag":"灌水","likes":12,"replies":[{"a":"688 睡不醒","t":"一句话"}]}],"shifts":[]}' },
                { role: 'user', content: '快穿局论坛，换一批 4 条帖子。作者用「三位编号 + 外号」现编，不要用这些名字：' +
                  _usedNick.slice(0, 6).join('、') + '。题材避开：' + (_tops.slice(0, 4).join(' / ') || '无') +
                  '。每帖正文一句，评论最多一条。只输出 JSON。' }
              ], 2000).then(function (t2) {
                const p2 = forumParse(t2);
                return { posts: posts.concat(p2.posts || []), shifts: shifts.concat(p2.shifts || []), retried: true };
              });
            }).then(function (res) {
              const posts = (res && res.posts) || [];
              if (!posts.length) {
                say('拿到回话了，但里面没有能用的帖子——多半是输出被截断。再点一次，或者把副 API 的模型换一个更听话的。');
                showToast('论坛没刷出东西，再试一次');
                return;
              }
              const added = forumAddPosts(posts);
              renderForum();
              if (res.shifts && res.shifts.length) applyRosterShifts(res.shifts);
              const atMe = posts.filter(function (x) { return x.atMe; }).length;
              showToast('论坛刷新了 ' + added + ' 条' + (atMe ? '，有人 @ 了你' : '') + (res.retried ? '（补要了一次）' : ''));
            }).catch(function (e) {
              const why = (e && e.message) ? e.message : '副 API 无响应';
              say('刷新失败：' + why);
              showToast('刷新失败：' + why);
            }).then(function () {
              clearTimeout(guard);
              unlock();
            });
          }

          function forumSubmit() {
            const st = forumState();
            const ti = hostDoc.getElementById('st-wh-forum-newtitle');
            const bo = hostDoc.getElementById('st-wh-forum-newbody');
            if (!ti || !bo) return;
            const title = (ti.value || '').trim();
            const body = (bo.value || '').trim();
            if (!title && !body) { showToast('标题或内容总得写一个'); return; }
            const post = {
              id: st.nextId++, title: title || body.slice(0, 18), body: body, tag: '自述',
              author: '我', likes: 0, replies: [], mine: true, time: Date.now()
            };
            st.posts.unshift(post);
            const full = title + '\n' + body;
            const atNames = (Array.isArray(appState.player && appState.player.npcList) ? appState.player.npcList : [])
              .map(function (x) { return x && x.name; })
              .filter(function (n) { return n && full.indexOf('@' + n) >= 0; });
            if (atNames.length) {
              addPending('[论坛@] 我在局内论坛发帖点名了 ' + atNames.join('、') + '（帖子：「' + (title || body.slice(0, 18)) + '」）。下一轮要体现出他们看到了这条帖子，反应要克制，不是立刻跑来见面。', '论坛');
              showToast('已 @ ' + atNames.join('、') + '，下一轮他们会看到');
            }
            ti.value = ''; bo.value = '';
            const box = hostDoc.getElementById('st-wh-forum-newbox');
            if (box) box.style.display = 'none';
            saveState();
            renderForum();
            openPostDetail(post.id);
            showToast('已发帖，等回复…');
            forumReply(post.id);
          }

          const _replyBusy = {};
          const _replyErr = {};
          function forumReply(pid, isRetry) {
            const st = forumState();
            const post = st.posts.filter(function (p) { return p.id === pid; })[0];
            if (!post) return;
            const cfg = (function () { try { return getActiveApi(); } catch (e) { return null; } })();
            if (!cfg || !cfg.base || !cfg.key || !cfg.model) {
              _replyErr[pid] = '副 API 还没配好，评论区拉不到人。去「设置」里填渠道、密钥和模型。';
              if (_postOpenId === pid) renderPostDetail();
              return;
            }
            _replyBusy[pid] = true;
            _replyErr[pid] = '';
            if (_postOpenId === pid) renderPostDetail();
            const sys = '你在扮演快穿局内部论坛的围观群众。给下面这条帖子写 2 到 3 条新评论，语气口语、有梗、各不相同，有的阴阳有的认真。'
              + '如果楼里已经有评论（尤其是楼主的最后一句），要接住那个话头回，别自说自话，也别重复别人说过的意思。'
              + '作者名用「三位编号 + 外号」的散人写法，不要用已经出现过的名字。'
              + (isRetry
                ? '只输出一个 JSON 对象，第一个字符必须是左花括号，形如 {"replies":[{"a":"057 断网人","t":"一句话"}]}。不要输出数组，不要前言，不要代码块。'
                : '只输出 JSON：{"replies":[{"a":"昵称","t":"一句话"}]}');
            const usr = '论坛环境：\n' + forumCtx() + '\n\n帖子作者：' + post.author + '\n标题：' + post.title + '\n正文：' + post.body +
              (post.replies && post.replies.length
                ? ('\n\n楼里已有的评论（按先后）：\n' + post.replies.slice(-6).map(function (r) { return r.a + '：' + r.t; }).join('\n'))
                : '');
            return callSecondaryAPI([{ role: 'system', content: sys }, { role: 'user', content: usr }], 900).then(function (txt) {
              const obj = extractJson(txt);
              let arr = null;
              if (Array.isArray(obj)) arr = obj;
              else if (obj && Array.isArray(obj.replies)) arr = obj.replies;
              else if (obj && Array.isArray(obj.posts)) {
                for (let k = 0; k < obj.posts.length; k++) {
                  if (obj.posts[k] && Array.isArray(obj.posts[k].replies)) { arr = obj.posts[k].replies; break; }
                }
              }
              // 兜底：正文里散着一组 {"a":..,"t":..} 也认
              if (!arr || !arr.length) {
                const m = String(txt || '').match(/\{[^{}]{0,80}"t"\s*:\s*"[^"]*"[^{}]{0,40}\}/g);
                if (m && m.length) {
                  arr = m.map(function (s) { try { return JSON.parse(s); } catch (e) { return null; } }).filter(Boolean);
                }
              }
              const clean = (Array.isArray(arr) ? arr : []).filter(function (r) { return r && (r.t || r.text); })
                .map(function (r) { return { a: String(r.a || r.name || '匿名').slice(0, 14), t: String(r.t || r.text).slice(0, 160) }; })
                .slice(0, 3);
              if (!clean.length) {
                if (!isRetry) return forumReply(pid, true);
                _replyErr[pid] = 'AI 回话了，但没写成能用的评论（格式跑偏）。点「再试一次」。';
                return;
              }
              clean.forEach(function (r) { post.replies.push(r); });
              saveState();
              renderForum();
              if (_postOpenId === pid) renderPostDetail();
            }).catch(function (err) {
              if (!isRetry) return forumReply(pid, true);
              _replyErr[pid] = '评论没拉回来：' + String((err && err.message) || err || '未知原因').slice(0, 60);
            }).then(function () {
              _replyBusy[pid] = false;
              if (_postOpenId === pid) renderPostDetail();
            });
          }

          function fmtMention(text) {
            return esc(text).replace(/@([\u4e00-\u9fa5A-Za-z0-9_]{1,12})/g, '<span class="st-wh-mention">@$1</span>');
          }

          function renderAtBar() {
            const bar = hostDoc.getElementById('st-wh-forum-atbar');
            if (!bar) return;
            const names = (Array.isArray(appState.player && appState.player.npcList) ? appState.player.npcList : [])
              .map(function (x) { return x && x.name; })
              .filter(function (x) { return x && x !== '无'; })
              .slice(0, 8);
            if (!names.length) { bar.innerHTML = '<span style="font-size:10.5px;color:var(--wh-text-sub);">本世界还没有可 @ 的人</span>'; return; }
            bar.innerHTML = '<span class="st-wh-atlabel">@</span>' + names.map(function (n) {
              return '<button type="button" class="st-wh-atchip" data-at="' + esc(n) + '">' + esc(n) + '</button>';
            }).join('');
            bar.querySelectorAll('[data-at]').forEach(function (b) {
              b.onclick = function () {
                const ta = hostDoc.getElementById('st-wh-forum-newbody');
                if (!ta) return;
                const name = b.getAttribute('data-at');
                const token = '@' + name + ' ';
                if (ta.value.indexOf(token.trim()) < 0) ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + token;
                ta.focus();
              };
            });
          }

          function renderForum() {
            renderAtBar();
            const box = hostDoc.getElementById('st-wh-forum-list');
            if (!box) return;
            const st = forumState();
            const buzzEl = hostDoc.getElementById('st-wh-forum-buzz');
            if (buzzEl) buzzEl.textContent = '热度 ' + forumBuzz();
            if (!st.posts.length) {
              box.innerHTML = '<div class="st-wh-empty">版面还是空的。点「刷新版面」拉一批帖子，或者自己发一条。</div>';
              return;
            }
            box.innerHTML = st.posts.map(function (p) {
              const all = p.replies || [];
              const peek = all.slice(0, 2).map(function (r) {
                return '<div class="st-wh-fp-reply"><b>' + esc(r.a) + '</b>：' + fmtMention(r.t) + '</div>';
              }).join('');
              const brief = String(p.body || '');
              const shortBody = brief.length > 54 ? brief.slice(0, 54) + '…' : brief;
              return '<div class="st-wh-forum-post" data-pid="' + p.id + '">' +
                '<div class="st-wh-fp-head"><span class="st-wh-fp-tag">' + esc(p.tag) + '</span><span>' + esc(p.author) +
                '</span>' + (p.mine ? '<span style="color:var(--wh-text);">· 我的帖</span>' : '') +
                (p.atMe ? '<span class="st-wh-atme-dot">@ 你</span>' : '') + '</div>' +
                '<div class="st-wh-fp-title">' + fmtMention(p.title) + '</div>' +
                (shortBody ? '<div class="st-wh-fp-body">' + fmtMention(shortBody) + '</div>' : '') +
                peek +
                '<div class="st-wh-fp-foot">' +
                '<span>♡ ' + (p.likes || 0) + '</span>' +
                '<span>' + all.length + ' 条评论</span>' +
                '<button type="button" class="st-wh-mini-btn" data-open="' + p.id + '" style="margin-left:auto;">' +
                (all.length ? '展开评论区' : '去评论') + ' ›</button>' +
                '</div>' +
                '</div>';
            }).join('');
            box.querySelectorAll('[data-open]').forEach(function (b) {
              b.onclick = function (ev) {
                ev.stopPropagation();
                openPostDetail(parseInt(b.getAttribute('data-open'), 10));
              };
            });
            // 整张卡也能点进去
            box.querySelectorAll('.st-wh-forum-post').forEach(function (card) {
              card.onclick = function () { openPostDetail(parseInt(card.getAttribute('data-pid'), 10)); };
            });
          }

          // ---------------- 帖子详情层 ----------------
          let _postOpenId = null;

          function postLayerNode() {
            const modal = hostDoc.getElementById('st-wh-modal-wrap');
            if (!modal) return null;
            let layer = hostDoc.getElementById('st-wh-post-layer');
            if (!layer) {
              layer = hostDoc.createElement('div');
              layer.id = 'st-wh-post-layer';
              layer.className = 'st-wh-post-layer';
              modal.appendChild(layer);
            }
            return layer;
          }

          function closePostDetail() {
            const had = _postOpenId !== null;
            _postOpenId = null;
            const layer = hostDoc.getElementById('st-wh-post-layer');
            if (layer) layer.classList.remove('open');
            if (had) { try { renderForum(); } catch (e) {} }
          }

          function openPostDetail(pid) {
            _postOpenId = pid;
            renderPostDetail();
          }

          function renderPostDetail() {
            const layer = postLayerNode();
            if (!layer) return;
            const post = forumState().posts.filter(function (x) { return x.id === _postOpenId; })[0];
            if (!post) {
              _postOpenId = null;
              layer.classList.remove('open');
              showToast('这条帖子找不到了，刷一下版面');
              return;
            }
            layer.classList.add('open');
            const all = post.replies || [];
            const isBounty = /悬赏/.test(String(post.tag || ''));
            const cmts = all.length ? all.map(function (r) {
              return '<div class="st-wh-pd-cmt-row' + (r.a === '我' ? ' mine' : '') + '">' +
                '<div class="st-wh-pd-cmt-head">' + esc(r.a) + (r.a === '我' ? '（我）' : '') + '</div>' +
                '<div class="st-wh-pd-cmt-text">' + fmtMention(r.t) + '</div>' +
                '</div>';
            }).join('') : '<div class="st-wh-hint" style="padding:6px 0;">还没人说话，你可以先开个头。</div>';

            layer.innerHTML = '<div class="st-wh-pd-head">' +
              '<button type="button" class="st-wh-back-btn" id="st-wh-pd-back">返回</button>' +
              '<span class="st-wh-fp-tag">' + esc(post.tag) + '</span>' +
              '<span class="st-wh-pd-author">' + esc(post.author) + (post.mine ? ' · 我的帖' : '') + '</span>' +
              '</div>' +
              '<div class="st-wh-pd-scroll">' +
              '<div class="st-wh-pd-title">' + fmtMention(post.title) + '</div>' +
              (post.body ? '<div class="st-wh-pd-text">' + fmtMention(post.body) + '</div>' : '') +
              '<div class="st-wh-pd-meta">' +
              '<button type="button" class="st-wh-pd-like" id="st-wh-pd-like">' + (post.likedByMe ? '♥' : '♡') + ' ' + (post.likes || 0) + '</button>' +
              '<span>' + all.length + ' 条评论</span>' +
              (isBounty ? '<button type="button" class="st-wh-mini-btn" id="st-wh-pd-take" style="margin-left:auto;">接这个悬赏</button>' : '') +
              (post.atMe ? '<button type="button" class="st-wh-mini-btn" id="st-wh-pd-answer" style="margin-left:auto;">在主剧情里回应</button>' : '') +
              '</div>' +
              '<div class="st-wh-pd-sec">评论区</div>' +
              '<div class="st-wh-pd-cmts">' + cmts +
              (_replyBusy[post.id] ? '<div class="st-wh-pd-loading"><i></i><i></i><i></i> 有人正在敲键盘…</div>' : '') +
              (_replyErr[post.id] ? '<div style="margin:10px 0 0;padding:8px 10px;border:1px dashed var(--wh-brown-mid);border-radius:6px;font-size:11.5px;line-height:1.55;color:var(--wh-text2);background:var(--wh-surface);">' + esc(_replyErr[post.id]) + '<button type="button" id="st-wh-pd-retry" style="margin-left:8px;padding:3px 9px;border:1px solid var(--wh-text-sub);border-radius:4px;background:var(--wh-chip-bg);color:var(--wh-text);font-size:11px;">再试一次</button></div>' : '') +
              '</div>' +
              '</div>' +
              '<div class="st-wh-pd-foot">' +
              '<input type="text" id="st-wh-pd-input" placeholder="说点什么…" maxlength="120">' +
              '<button type="button" class="st-wh-submit-btn" id="st-wh-pd-send" style="flex:0 0 auto;padding:8px 14px;">发送</button>' +
              '</div>';

            const back = hostDoc.getElementById('st-wh-pd-back');
            if (back) back.onclick = closePostDetail;

            const like = hostDoc.getElementById('st-wh-pd-like');
            if (like) like.onclick = function () {
              if (post.likedByMe) { post.likedByMe = false; post.likes = Math.max(0, (post.likes || 0) - 1); }
              else { post.likedByMe = true; post.likes = (post.likes || 0) + 1; }
              saveState();
              renderPostDetail();
              renderForum();
            };

            const send = hostDoc.getElementById('st-wh-pd-send');
            const inp = hostDoc.getElementById('st-wh-pd-input');
            const doSend = function () {
              const txt = inp ? String(inp.value || '').trim() : '';
              if (!txt) return;
              if (!Array.isArray(post.replies)) post.replies = [];
              post.replies.push({ a: '我', t: txt.slice(0, 160) });
              if (inp) inp.value = '';
              saveState();
              renderPostDetail();
              renderForum();
              forumReply(post.id);
            };
            if (send) send.onclick = doSend;
            if (inp) inp.onkeydown = function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); doSend(); } };

            const take = hostDoc.getElementById('st-wh-pd-take');
            if (take) take.onclick = function () {
              addPending('[接取悬赏] ' + post.title + '\n[详情]: ' + String(post.body || '').slice(0, 120) + '\n[要演]: 这是别的世界发来的情报悬赏，我要用自己的路子去打听、交换或找人脉，不是在本世界跑腿。先把它落成一条 SUB 支线。', 'take-' + post.id);
              closePostDetail();
              showToast('已接下，下一轮自动带上');
            };

            const retryBtn = hostDoc.getElementById('st-wh-pd-retry');
            if (retryBtn) retryBtn.onclick = function () { _replyErr[post.id] = ''; forumReply(post.id); };

            const ans = hostDoc.getElementById('st-wh-pd-answer');
            if (ans) ans.onclick = function () {
              const my = inp && inp.value ? String(inp.value).trim() : '';
              if (!my) { showToast('先在下面的输入框里写下你要回的那句话'); if (inp) inp.focus(); return; }
              addPending('[论坛回应]\n[帖子]：' + post.title + '\n[原话]：' + String(post.body || '').slice(0, 80) + '\n[我要回]：' + my.slice(0, 120), 'ans-' + post.id);
              closePostDetail();
              showToast('已挂上，下一轮自动带上');
            };
          }

            // ============================================================
          // v0.3.0 正文下方选项条（模型同轮吐 CHOICE 行）
          // ============================================================
          // v0.5.0：选项由副 API 抽出来存在 appState.choices 里，正文里不再有 CHOICE 行。
          // 抽失败时保留上一批，不闪空，也不影响你继续点。
          function parseChoices() {
            const src = Array.isArray(appState.choices) ? appState.choices : [];
            return src.filter(function (x) { return x && x.act; }).slice(0, 3).map(function (x) {
              return { act: String(x.act).trim(), dir: String(x.dir || '').trim() };
            });
          }

          let _choiceOpen = false;
          function renderChoicePane() {
            try { injectStyles(); } catch (e) {}
            const strip = hostDoc.getElementById('st-wh-choice-strip');
            const box = hostDoc.getElementById('st-wh-choice-list');
            if (!strip || !box) return;
            const setC = function (id, v) { const el = hostDoc.getElementById(id); if (el) el.textContent = v; };
            const list = parseChoices();

            if (!list.length) {
              strip.className = 'st-wh-mainline-strip st-wh-choice-strip empty';
              setC('st-wh-choice-icon', '🎯');
              setC('st-wh-choice-title', '此刻可做');
              setC('st-wh-choice-desc', '等系统 001 记下这一步');
              setC('st-wh-choice-go', '—');
              strip.onclick = null;
              box.style.display = 'none';
              box.innerHTML = '';
              _choiceOpen = false;
              return;
            }

            const sig = list.map(function (x) { return x.act + '|' + x.dir; }).join('||');
            const changed = sig !== strip.getAttribute('data-sig');
            strip.setAttribute('data-sig', sig);
            setC('st-wh-choice-icon', '🎯');
            setC('st-wh-choice-title', '此刻可做 · ' + list.length + ' 个方向');
            setC('st-wh-choice-desc', list[0].act + (list[0].dir ? ' · ' + list[0].dir : ''));
            setC('st-wh-choice-go', _choiceOpen ? '▴' : '▾');
            strip.className = 'st-wh-mainline-strip st-wh-choice-strip' + (_choiceOpen ? ' open' : '');

            if (changed) {
              box.innerHTML = list.map(function (x, i) {
                return '<button type="button" class="st-wh-choice-btn" data-ci="' + i + '">' +
                  '<span class="ca">' + (i + 1) + '.</span>' +
                  '<span><span class="cd">' + esc(x.act) + '</span>' +
                  (x.dir ? '　' + esc(x.dir) : '') + '</span></button>';
              }).join('');
              box.querySelectorAll('[data-ci]').forEach(function (b) {
                b.onclick = function () {
                  const cc = list[parseInt(b.getAttribute('data-ci'), 10)];
                  if (!cc) return;
                  _choiceOpen = false;
                  sendAndTriggerAI(cc.act + (cc.dir ? '（' + cc.dir + '）' : ''), true);
                };
              });
            }
            box.style.display = _choiceOpen ? 'flex' : 'none';
            strip.onclick = function (e) {
              if (e) e.stopPropagation();
              _choiceOpen = !_choiceOpen;
              box.style.display = _choiceOpen ? 'flex' : 'none';
              strip.classList.toggle('open', _choiceOpen);
              setC('st-wh-choice-go', _choiceOpen ? '▴' : '▾');
            };
          }

          if (!window.__stWhChoiceTimer) {
            window.__stWhChoiceTimer = setInterval(function () {
              try { renderChoicePane(); } catch (e) {}
            }, 4000);
          }

          function renderApiList() {
            const box = hostDoc.getElementById('st-wh-api-list');
            if (!box) return;
            const cfg = appState.api;
            if (!cfg.configs.length) {
              box.innerHTML = '<div class="st-wh-card" style="color:var(--wh-text2);">还没有配置副 API。面板数据全靠副 API 读取正文抽取——不填这一栏，面板就不会自己更新（星币、道具这些本地操作不受影响）。</div>';
              return;
            }
            box.innerHTML = cfg.configs.map(function (c) {
              const active = c.id === (cfg.activeId || cfg.configs[0].id);
              return '<div class="st-wh-api-item ' + (active ? 'active' : '') + '">' +
                '<div><strong>' + esc(c.name || '未命名') + '</strong>' + (active ? ' <span class="st-wh-badge">使用中</span>' : '') +
                '<div class="st-wh-hint">' + esc(c.model || '未填模型') + ' · ' + esc(normalizeBase(c.base)) + '</div></div>' +
                '<div style="display:flex;gap:6px;">' +
                '<button type="button" class="st-wh-mini-btn gray" data-use="' + c.id + '">使用</button>' +
                '<button type="button" class="st-wh-mini-btn gray" data-edit="' + c.id + '">编辑</button>' +
                '<button type="button" class="st-wh-mini-btn red" data-del="' + c.id + '">删除</button>' +
                '</div></div>';
            }).join('');
            box.querySelectorAll('[data-use]').forEach(function (b) {
              b.onclick = function () {
                appState.api.activeId = b.getAttribute('data-use');
                saveState();
                renderApiList();
                showToast('已切换副 API');
              };
            });
            box.querySelectorAll('[data-edit]').forEach(function (b) {
              b.onclick = function () {
                const id = b.getAttribute('data-edit');
                const c = appState.api.configs.find(function (x) { return x.id === id; });
                if (!c) return;
                editingApiId = id;
                const map = { 'st-wh-api-name': c.name, 'st-wh-api-base': c.base, 'st-wh-api-key': c.key, 'st-wh-api-model': c.model, 'st-wh-api-temp': c.temp };
                Object.keys(map).forEach(function (k) {
                  const el = hostDoc.getElementById(k);
                  if (el) el.value = map[k] === undefined ? '' : map[k];
                });
                const title = hostDoc.getElementById('st-wh-api-form-title');
                if (title) title.textContent = '✏️ 编辑配置：' + (c.name || '未命名');
                const fold = hostDoc.getElementById('st-wh-api-form-fold');
                if (fold) fold.open = true;
                const tip = hostDoc.getElementById('st-wh-api-form-tip');
                if (tip) tip.textContent = '展开中';
              };
            });
            box.querySelectorAll('[data-del]').forEach(function (b) {
              b.onclick = function () {
                const id = b.getAttribute('data-del');
                appState.api.configs = appState.api.configs.filter(function (x) { return x.id !== id; });
                if (appState.api.activeId === id) appState.api.activeId = appState.api.configs[0] ? appState.api.configs[0].id : '';
                if (editingApiId === id) editingApiId = '';
                saveState();
                renderApiList();
                showToast('已删除配置');
              };
            });
          }

          // ============================================================
          // 10. 事件绑定
          // ============================================================
          function switchTab(tabName) {
            try { closePostDetail(); } catch (e) {}
            const modal = hostDoc.getElementById('st-wh-modal-wrap');
            if (!modal) return;
            modal.querySelectorAll('.st-wh-pane').forEach(function (pane) {
              pane.classList.toggle('active', pane.id === 'st-wh-pane-' + tabName);
            });
            modal.querySelectorAll('.st-wh-navcell').forEach(function (cell) {
              cell.classList.toggle('on', cell.getAttribute('data-nav') === tabName);
            });
            closeNavGrid();
            const cbox = modal.querySelector('.st-wh-content');
            if (cbox) cbox.scrollTop = 0;
            if (tabName === 'forum') renderForum();
            updatePageNav();
          }

          // 翻页按钮：内容区一屏一屏翻，兜住「手指滑不动」的情况
          function updatePageNav() {
            const modal = hostDoc.getElementById('st-wh-modal-wrap');
            const nav = hostDoc.getElementById('st-wh-pagenav');
            const c = modal && modal.querySelector('.st-wh-content');
            if (!nav || !c) return;
            const can = c.scrollHeight > c.clientHeight + 8;
            nav.hidden = !can;
          }

          function installPageNav(modal) {
            if (!modal) return;
            if (modal.querySelector('#st-wh-pagenav')) return;
            const col = modal.querySelector('.st-wh-main-col');
            if (!col) return;
            const nav = hostDoc.createElement('div');
            nav.className = 'st-wh-pagenav';
            nav.id = 'st-wh-pagenav';
            nav.hidden = true;
            nav.innerHTML = '<button type="button" data-dir="-1" title="上一屏">▲</button>' +
                            '<button type="button" data-dir="1" title="下一屏">▼</button>';
            modal.appendChild(nav);
            nav.addEventListener('click', function (ev) {
              const b = ev.target && ev.target.closest ? ev.target.closest('button[data-dir]') : null;
              if (!b) return;
              ev.preventDefault();
              ev.stopPropagation();
              const c = modal.querySelector('.st-wh-content');
              if (!c) return;
              const dir = Number(b.getAttribute('data-dir')) || 1;
              const step = Math.max(120, Math.round(c.clientHeight * 0.82));
              try { c.scrollBy({ top: dir * step, behavior: 'smooth' }); }
              catch (e) { c.scrollTop = c.scrollTop + dir * step; }
              setTimeout(updatePageNav, 340);
            });
            const c = modal.querySelector('.st-wh-content');
            if (c) c.addEventListener('scroll', updatePageNav, { passive: true });
            hostWin.addEventListener('resize', updatePageNav);
            updatePageNav();          }

          function closeNavGrid() {
            const g = hostDoc.getElementById('st-wh-nav-grid');
            const m = hostDoc.getElementById('st-wh-nav-mask');
            if (g) g.classList.remove('open');
            if (m) m.classList.remove('open');
          }

          function toggleNavGrid() {
            const g = hostDoc.getElementById('st-wh-nav-grid');
            if (!g) return;
            const willOpen = !g.classList.contains('open');
            if (willOpen) buildNavGrid();
            g.classList.toggle('open', willOpen);
            const m = hostDoc.getElementById('st-wh-nav-mask');
            if (m) m.classList.toggle('open', willOpen);
          }

          const NAV_ITEMS = [
            ['home', '◆', '玩家首页'], ['compass', '◈', '时空罗盘'], ['quest', '▤', '委托公告'],
            ['forum', '✦', '局内论坛'], ['shop', '▣', '皮埃尔商城'], ['bag', '▢', '冒险者行囊'],
            ['npc', '◉', '人脉雷达'], ['system', '⚙', '系统001'], ['settings', '◌', '设置']
          ];

          function buildNavGrid() {
            const g = hostDoc.getElementById('st-wh-nav-grid');
            if (!g) return;
            const cur = hostDoc.querySelector('.st-wh-pane.active');
            const curId = cur ? String(cur.id).replace('st-wh-pane-', '') : 'home';
            g.innerHTML = NAV_ITEMS.map(function (it) {
              return '<button type="button" class="st-wh-navcell' + (it[0] === curId ? ' on' : '') +
                '" data-nav="' + it[0] + '"><span class="ci">' + it[1] + '</span>' + it[2] + '</button>';
            }).join('');
            g.querySelectorAll('[data-nav]').forEach(function (b) {
              b.onclick = function () { switchTab(b.getAttribute('data-nav')); };
            });
          }

          function bindModalEvents(modal) {
            modal.querySelector('#st-wh-btn-close').onclick = closeModal;

            const navBtn = modal.querySelector('#st-wh-btn-nav');
            if (navBtn) navBtn.onclick = function (e) { e.stopPropagation(); toggleNavGrid(); };
            if (!appState.ui.navSeen) {
              appState.ui.navSeen = true;
              saveState();
              setTimeout(function () { try { toggleNavGrid(); } catch (e) {} }, 260);
            }
            const navMask = modal.querySelector('#st-wh-nav-mask');
            if (navMask) navMask.onclick = closeNavGrid;
            buildNavGrid();

            // 用事件委托兜底：万一按钮节点被重建、直接 onclick 掉了，点下去照样生效
            modal.addEventListener('click', function (ev) {
              const el = (ev.target && ev.target.closest) ? ev.target.closest('#st-wh-forum-refresh') : null;
              if (!el) return;
              ev.preventDefault();
              forumRefresh(true);
            }, true);
            const fr = modal.querySelector('#st-wh-forum-refresh');
            if (fr && !fr.onclick) fr.onclick = function () { forumRefresh(true); };
            const fn = modal.querySelector('#st-wh-forum-new');
            if (fn) fn.onclick = function () {
              const box = hostDoc.getElementById('st-wh-forum-newbox');
              if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
            };
            const fc = modal.querySelector('#st-wh-forum-cancel');
            if (fc) fc.onclick = function () {
              const box = hostDoc.getElementById('st-wh-forum-newbox');
              if (box) box.style.display = 'none';
            };
            const fs = modal.querySelector('#st-wh-forum-send');
            if (fs) fs.onclick = forumSubmit;

            modal.querySelectorAll('[data-goto]').forEach(function (el) {
              el.onclick = function () { switchTab(el.getAttribute('data-goto')); };
            });

            // 顶部全局刷新
            modal.querySelector('#st-wh-btn-global-refresh').onclick = function () {
              if (appState._busy) return;
              refreshAllByAPI();
            };

            // 同步失败条：点一下立即重试
            const syncWarn = modal.querySelector('#st-wh-sync-warn');
            if (syncWarn) {
              syncWarn.onclick = function () {
                const s = (typeof ensureSyncState === 'function') ? ensureSyncState() : null;
                if (s && s.busy) { showToast('正在同步，等它一下'); return; }
                refreshAllByAPI();
              };
            }

            // 通关纪念册展开/收起
            const albumToggle = modal.querySelector('#st-wh-btn-album-toggle');
            if (albumToggle) {
              albumToggle.onclick = function () {
                appState.ui.albumOpen = !appState.ui.albumOpen;
                saveState();
                renderClearedAlbum();
              };
            }

            // 快穿局排名展开/收起
            const rankToggle = modal.querySelector('#st-wh-btn-rank-toggle');
            if (rankToggle) {
              rankToggle.onclick = function () {
                appState.ui.rankOpen = !appState.ui.rankOpen;
                saveState();
                renderRankBox();
              };
            }

            // 头像
            const avatarBox = modal.querySelector('#st-wh-home-avatar');
            const picker = modal.querySelector('#st-wh-avatar-picker');


            if (avatarBox) {
              const av = appState.player.avatar || '';
              if (av && /^https?:|^data:/.test(av)) avatarBox.innerHTML = '<img src="' + esc(av) + '" alt="" />' + frameHtml('__me__');
              else avatarBox.innerHTML = esc(av || '🧭') + frameHtml('__me__');
              avatarBox.onclick = function () {
                openAvatarPicker('__me__', function (v) {
                  appState.player.avatar = v || '🧭';
                  saveState();
                  renderAllViews();
                });
              };
            }
            if (picker) picker.style.display = 'none';

            // 世界概述：编辑并锁定
            (function () {
              const editBtn = modal.querySelector('#st-wh-lore-edit');
              const box = modal.querySelector('#st-wh-lore-editbox');
              const saveBtn = modal.querySelector('#st-wh-lore-save');
              const unlockBtn = modal.querySelector('#st-wh-lore-unlock');
              if (!editBtn || !box) return;
              const fill = function () {
                const lo = appState.player.lore || {};
                box.querySelector('#st-wh-lore-e-world').value = lo.world || '';
                box.querySelector('#st-wh-lore-e-fault').value = lo.fault || '';
                box.querySelector('#st-wh-lore-e-end').value = lo.end || '';
              };
              editBtn.onclick = function () {
                if (box.style.display === 'none') { fill(); box.style.display = 'block'; }
                else box.style.display = 'none';
              };
              if (saveBtn) saveBtn.onclick = function () {
                appState.player.lore = {
                  world: box.querySelector('#st-wh-lore-e-world').value.trim(),
                  fault: box.querySelector('#st-wh-lore-e-fault').value.trim(),
                  end: box.querySelector('#st-wh-lore-e-end').value.trim()
                };
                if (!appState.flags) appState.flags = {};
                appState.flags.loreLocked = true;
                saveState();
                injectLore();
                box.style.display = 'none';
                renderAllViews();
                showToast('🔒 世界档案已锁定，模型再给也不会覆盖');
              };
              // 面板里的世界概述是副 API 从正文读出来的一句评语，读歪了就会一直挂在那里。
              // 觉得它不对：一键清掉，并锁住，别让下一轮再写回来。
              const clearBtn = modal.querySelector('#st-wh-lore-clear');
              if (clearBtn) clearBtn.onclick = function () {
                appState.player.lore = {};
                try {
                  const k = String(worldIdOf(zoneWorld() || '__home', false) || '__home');
                  if (appState.loreAt) delete appState.loreAt[k];
                } catch (e) {}
                if (!appState.flags) appState.flags = {};
                appState.flags.loreLocked = true;
                saveState();
                try { injectLore(); } catch (e) {}
                box.style.display = 'none';
                renderAllViews();
                showToast('🗑 已清空这个世界的概述，并锁住不再自动写');
              };
              if (unlockBtn) unlockBtn.onclick = function () {
                if (appState.flags) appState.flags.loreLocked = false;
                saveState();
                box.style.display = 'none';
                renderAllViews();
                showToast('↩ 已恢复跟随模型');
              };
            })();

            // 首页快捷：一键直发，无需碰输入框
            modal.querySelector('#st-wh-quick-random').onclick = function () {
              // 跟罗盘上的随机同一套池子：被禁选跳过
              const rw = pickAllowed(WORLDS_LIST, 'world');
              const rr = pickAllowed(RELATIONS_LIST, 'relation');
              const pp = pickAllowed(PLACEMENTS_LIST, 'placement');
              // 「自定义」要靠玩家自己写设定，随机会抽出个空指令，排除掉
              const gg = pickAllowed(GENRES_LIST.slice(0, Math.max(1, GENRES_LIST.length - 1)), 'genre');
              try { enterDungeon(rw.name); } catch (e) {}
              sendAndTriggerAI('[进入新副本]\n[世界]: ' + rw.name + '\n[记忆模式]: ' + appState.player.mode + '\n[宿命关系]: ' + rr.name + '\n[落点]: ' + pp.name + '\n[原作类型]: ' + gg.name, true, { onSent: markBound });
            };

            const quickExitBtn = modal.querySelector('#st-wh-quick-exit');
            if (quickExitBtn) quickExitBtn.onclick = function () {
              armSettle(this, function () {
                leaveDungeon({ settle: true });
                sendAndTriggerAI('[结算脱离副本]\n[结算]: 发放星币与结算评价（S/A/B/C）\n[清理]: 清点行囊，东西都带走，不要演道具消失\n[去向]: 无缝返回原角色卡主世界进入副本前的那一秒', true);
              });
            };

            // 入口开关
            const chkNative = modal.querySelector('#st-wh-chk-native');
            const chkBall = modal.querySelector('#st-wh-chk-ball');
            chkNative.onchange = function () {
              appState.ui.showNativeBtn = chkNative.checked;
              saveState();
              applyEntryVisibility();
              syncNativeEntry(true);
              showToast(chkNative.checked ? '✅ 已显示底部按钮' : '🙈 已隐藏底部按钮');
            };
            chkBall.onchange = function () {
              appState.ui.showFloatBall = chkBall.checked;
              saveState();
              applyEntryVisibility();
              showToast(chkBall.checked ? '✅ 已显示悬浮球' : '🙈 已隐藏悬浮球');
            };
            const chkChatOnly = modal.querySelector('#st-wh-chk-chatonly');
            if (chkChatOnly) {
              chkChatOnly.onchange = function () {
                appState.ui.chatOnly = chkChatOnly.checked;
                saveState();
                applyEntryVisibility();
                showToast(chkChatOnly.checked ? '📌 悬浮球只在聊天界面显示' : '📌 悬浮球在所有界面显示');
              };
            }

            // 罗盘：一键直发开启新世界
            const cWorld = modal.querySelector('#st-wh-custom-world-input');
            if (cWorld) cWorld.oninput = updateCompassPreview;
            const cRel = modal.querySelector('#st-wh-custom-relation');
            if (cRel) cRel.oninput = updateCompassPreview;
            const cPlace = modal.querySelector('#st-wh-custom-placement');
            if (cPlace) cPlace.oninput = updateCompassPreview;
            const cGenre = modal.querySelector('#st-wh-custom-genre');
            if (cGenre) cGenre.oninput = function () {
              selectedCompass.customGenre = cGenre.value.trim();
              updateCompassPreview();
            };
            modal.querySelector('#st-wh-compass-send').onclick = function () {
              const cmd = modal.querySelector('#st-wh-compass-preview').value.trim();
              const _mm = cmd.match(/\[世界\]\s*[:：]\s*([^\n]+)/);
              const _dn = String(_mm ? _mm[1] : (selectedCompass.world || '新世界')).trim().slice(0, 24);
              // 先把这个世界的人排好，再发正文：面板一进来就能看见「我是谁、这里都有谁」
              try {
                const _g = selectedCompass.genre || '';
                const _c = (modal.querySelector('#st-wh-custom-world-input') || {}).value || '';
                generateWorldCast(String(_mm ? _mm[1] : selectedCompass.world || '新世界'), _g, _c);
              } catch (e) {}
              // 玩家按下发送 = 已经决定进这个副本。副本名当场写死，后面正文再怎么叫都改不了它。
              try { enterDungeon(_dn); } catch (e) {}
              sendAndTriggerAI(cmd, true, { onSent: markBound });
            };

            // 委托与静默同步条
            modal.querySelector('#st-wh-refresh-commission').onclick = function () {
              if (appState._busy) return;
              refreshCommissions();
            };
            const _hn = modal.querySelector('#st-wh-home-name');
            if (_hn) _hn.onclick = function (ev) { ev.stopPropagation(); toggleSysBubble(); };
            modal.addEventListener('click', function (ev) {
              const b = modal.querySelector('#st-wh-001-bubble');
              if (!b || b.style.display === 'none') return;
              if (ev.target && ev.target.closest && (ev.target.closest('#st-wh-001-bubble') || ev.target.closest('#st-wh-home-name'))) return;
              hideSysBubble();
            }, true);
            const _rb = modal.querySelector('#st-wh-npc-rebuild');
            if (_rb) {
              let _armed = false; let _t = null;
              _rb.onclick = function () {
                if (!_armed) {
                  _armed = true;
                  _rb.textContent = '⚠️ 再点一次';
                  clearTimeout(_t);
                  _t = setTimeout(function () { _armed = false; _rb.textContent = '↻ 重算'; }, 4000);
                  return;
                }
                _armed = false; clearTimeout(_t);
                _rb.textContent = '↻ 重算';
                try { rebuildRoster(); } catch (e) {}
              };
            }
            const _vm = modal.querySelector('#st-wh-npc-view-map');
            if (_vm) _vm.onclick = function () { setNpcView('map'); };
            const _vl = modal.querySelector('#st-wh-npc-view-list');
            if (_vl) _vl.onclick = function () { setNpcView('list'); };
            modal.querySelector('#st-wh-pending-send-now').onclick = function () {
              // 原来是「把变动发给 AI」，那等于替玩家发消息，已废弃。
              // 现在这个按钮只做一件事：让面板重新读一遍最近几段正文，把数据补上。
              try { autoSync({ manual: true }); } catch (e) {}
            };
            modal.querySelector('#st-wh-pending-clear').onclick = function () {
              appState.pending = [];
              saveState();
              renderAllViews();
              showToast('已清空待同步记录');
            };

            const questSettleBtn = modal.querySelector('#st-wh-quest-settle');
            if (questSettleBtn) questSettleBtn.onclick = function () {
              armSettle(this, function () {
                (appState.pendingExit = true, sendAndTriggerAI('[结算脱离副本]\n[结算]: 发放星币与结算评价\n[清理]: 清点行囊，东西都带走，不要演道具消失\n[去向]: 返回主世界进入副本前的那一秒', true));
              });
            };

            // 行囊：支持静默保存、静默使用、立即触发AI当场演绎
            modal.querySelector('#st-wh-bag-save-slot').onclick = function () {
              const val = modal.querySelector('#st-wh-bag-edit-input').value.trim() || '空置格';
              appState.player.bag[selectedBagIndex] = val;
              saveState();
              renderAllViews();
              showToast('🎒 第' + (selectedBagIndex + 1) + '格已更新为：' + val);
            };
            modal.querySelector('#st-wh-bag-send').onclick = function () {
              useBagItem(selectedBagIndex, false);
            };
            modal.querySelector('#st-wh-bag-trigger-now').onclick = function () {
              const curItem = appState.player.bag[selectedBagIndex];
              if (!curItem || curItem === '空置格') {
                const customCmd = modal.querySelector('#st-wh-bag-preview').value.trim();
                if (customCmd) sendAndTriggerAI(customCmd, true);
                return;
              }
              useBagItem(selectedBagIndex, true);
            };

            // 系统 001 脑内呼机直发互动
            modal.querySelectorAll('[data-sys-quick]').forEach(function (btn) {
              btn.onclick = function () {
                const txt = btn.getAttribute('data-sys-quick');
                if (txt) {
                  const parts = String(txt).split('|');
                  const cmd = parts.length > 1 ? ('[呼机001]\n[内容]: ' + parts.slice(1).join('|')) : txt;
                  sendAndTriggerAI(cmd, true);
                }
              };
            });
            const sysSendBtn = modal.querySelector('#st-wh-sys-chat-send');
            const sysInput = modal.querySelector('#st-wh-sys-chat-input');
            if (sysSendBtn && sysInput) {
              sysSendBtn.onclick = function () {
                const val = sysInput.value.trim();
                if (!val) { showToast('先输入你想对 001 说的话'); return; }
                sysInput.value = '';
                sendAndTriggerAI('[呼机001]\n[内容]: ' + val, true);
              };
            }

            // API 设置
            modal.querySelector('#st-wh-api-eye').onclick = function () {
              const el = modal.querySelector('#st-wh-api-key');
              el.type = el.type === 'password' ? 'text' : 'password';
            };

            modal.querySelector('#st-wh-api-models').onclick = function () {
              const base = modal.querySelector('#st-wh-api-base').value.trim();
              const key = modal.querySelector('#st-wh-api-key').value.trim();
              if (!base || !key) { showToast('⚠️ 先填地址和密钥'); return; }
              const box = modal.querySelector('#st-wh-api-model-list');
              box.innerHTML = '<div class="st-wh-hint">正在拉取模型…</div>';
              fetch(normalizeBase(base) + '/models', { headers: { 'Authorization': 'Bearer ' + key } })
                .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
                .then(function (json) {
                  const list = (json && json.data) || [];
                  if (!list.length) throw new Error('没有返回模型');
                  box.innerHTML = list.slice(0, 60).map(function (m) {
                    return '<button type="button" class="st-wh-mini-btn gray" data-model="' + esc(m.id) + '" style="margin:3px 3px 0 0;">' + esc(m.id) + '</button>';
                  }).join('');
                  box.querySelectorAll('[data-model]').forEach(function (b) {
                    b.onclick = function () {
                      modal.querySelector('#st-wh-api-model').value = b.getAttribute('data-model');
                    };
                  });
                })
                .catch(function (err) {
                  box.innerHTML = '<div class="st-wh-hint" style="color:var(--wh-red-deep);">拉取失败：' + esc(err.message) + '（可直接手填模型名）</div>';
                });
            };

            const checkBtn = modal.querySelector('#st-wh-check-run');
            if (checkBtn) checkBtn.onclick = function () { runDiagnostics(); };

            modal.querySelector('#st-wh-api-test').onclick = function () {
              const base = modal.querySelector('#st-wh-api-base').value.trim();
              const key = modal.querySelector('#st-wh-api-key').value.trim();
              const model = modal.querySelector('#st-wh-api-model').value.trim();
              if (!base || !key || !model) { showToast('⚠️ 地址、密钥、模型都要填'); return; }
              showToast('🔍 正在测试…');
              const t0 = Date.now();
              fetch(normalizeBase(base) + '/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
                body: JSON.stringify({ model: model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 8 })
              }).then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
              }).then(function () {
                showToast('✅ 连接正常（' + (Date.now() - t0) + 'ms）');
              }).catch(function (err) {
                showToast('❌ 连接失败：' + err.message);
              });
            };

            modal.querySelector('#st-wh-api-save').onclick = function () {
              const name = modal.querySelector('#st-wh-api-name').value.trim() || '未命名配置';
              const base = modal.querySelector('#st-wh-api-base').value.trim();
              const key = modal.querySelector('#st-wh-api-key').value.trim();
              const model = modal.querySelector('#st-wh-api-model').value.trim();
              const temp = modal.querySelector('#st-wh-api-temp').value.trim() || '0.3';
              if (!base || !key || !model) { showToast('⚠️ 地址、密钥、模型都不能空'); return; }
              if (editingApiId) {
                const c = appState.api.configs.find(function (x) { return x.id === editingApiId; });
                if (c) { c.name = name; c.base = base; c.key = key; c.model = model; c.temp = temp; }
              } else {
                const id = 'api_' + Date.now();
                appState.api.configs.push({ id: id, name: name, base: base, key: key, model: model, temp: temp });
                if (!appState.api.activeId) appState.api.activeId = id;
              }
              saveState();
              editingApiId = '';
              const title = modal.querySelector('#st-wh-api-form-title');
              if (title) title.textContent = '➕ 新增配置';
              ['st-wh-api-name', 'st-wh-api-base', 'st-wh-api-key', 'st-wh-api-model'].forEach(function (id) {
                const el = modal.querySelector('#' + id); if (el) el.value = '';
              });
              modal.querySelector('#st-wh-api-model-list').innerHTML = '';
              renderApiList();
              showToast('💾 配置已保存');
            };

            // 作者模式（隐藏）：连点版本号 5 下
            function syncDevBox() {
              if (!appState.flags) appState.flags = { bound: false };
              const on = !!appState.flags.dev;
              const sec = modal.querySelector('#st-wh-dev-sec');
              const box = modal.querySelector('#st-wh-dev-box');
              if (sec) sec.style.display = on ? '' : 'none';
              if (box) box.style.display = on ? '' : 'none';
            }
            let devTap = 0, devTapTimer = null;
            const devTrigger = modal.querySelector('#st-wh-dev-trigger');
            if (devTrigger) {
              devTrigger.onclick = function () {
                devTap++;
                clearTimeout(devTapTimer);
                devTapTimer = setTimeout(function () { devTap = 0; }, 1200);
                if (devTap >= 5) {
                  devTap = 0;
                  if (!appState.flags) appState.flags = { bound: false };
                  appState.flags.dev = !appState.flags.dev;
                  saveState();
                  syncDevBox();
                  showToast(appState.flags.dev ? '🔧 作者模式已解锁' : '🔒 作者模式已关闭');
                }
              };
            }
            const devCoins = modal.querySelector('#st-wh-dev-coins');
            if (devCoins) devCoins.onclick = function () {
              appState.player.coins = String(coinsNum(appState.player.coins) + 10000);
              saveState(); renderAllViews(); showToast('💰 星币 +10000');
            };
            const devHeal = modal.querySelector('#st-wh-dev-heal');
            if (devHeal) devHeal.onclick = function () {
              appState.player.hp = 100; appState.player.sp = 100; appState.player.cond = '正常';
              saveState(); renderAllViews(); showToast('❤️ 生命与体力已回满');
            };
            const devOff = modal.querySelector('#st-wh-dev-off');
            if (devOff) devOff.onclick = function () {
              appState.flags.dev = false; saveState(); syncDevBox(); showToast('🔒 作者模式已关闭');
            };
            syncDevBox();

            // 数据
            modal.querySelector('#st-wh-data-export').onclick = function () {
              try {
                const snapshot = JSON.parse(JSON.stringify(appState));
                if (snapshot.api && Array.isArray(snapshot.api.configs)) {
                  snapshot.api.configs.forEach(function (cfig) {
                    if (cfig) { cfig.key = ''; cfig.keyRedacted = true; }
                  });
                }
                if (snapshot.player) snapshot.player.avatar = '';
                delete snapshot._scope;
                const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
                const a = hostDoc.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = '快穿面板存档_' + new Date().toISOString().slice(0, 10) + '.json';
                hostDoc.body.appendChild(a);
                a.click();
                hostDoc.body.removeChild(a);
                showToast('⬇ 已导出（不含 API 密钥与头像图片）');
              } catch (e) { showToast('导出失败'); }
            };

            modal.querySelector('#st-wh-data-import-btn').onclick = function () {
              modal.querySelector('#st-wh-data-import').click();
            };

            modal.querySelector('#st-wh-data-import').onchange = function (e) {
              const file = e.target.files && e.target.files[0];
              // 选完立刻清 value，否则同一个文件第二次选不会触发 change
              try { e.target.value = ''; } catch (e2) {}
              if (!file) return;
              const reader = new FileReader();
              reader.onload = function () {
                try {
                  const obj = JSON.parse(reader.result);
                  if (obj.player && typeof obj.player === 'object') {
                    const pl = JSON.parse(JSON.stringify(obj.player));
                    // 脏数据会让 renderAllViews 直接白屏，先把类型不对劲的字段剔掉
                    ['subs', 'pool', 'sale', 'bag', 'cleared', 'npcList', 'limitedItems'].forEach(function (k) {
                      if (pl[k] !== undefined && !Array.isArray(pl[k])) delete pl[k];
                    });
                    if (pl.lore !== undefined && pl.lore !== null && typeof pl.lore !== 'object') delete pl.lore;
                    if (pl.sys !== undefined && pl.sys !== null && typeof pl.sys !== 'object') delete pl.sys;
                    Object.assign(appState.player, pl);
                  }
                  if (obj.ui && typeof obj.ui === 'object') Object.assign(appState.ui, obj.ui);
                  // 导出带了什么，导入就接什么：绑定标记、雷达解锁、待同步、论坛、名册、选项都不能丢
                  if (obj.flags && typeof obj.flags === 'object') appState.flags = Object.assign({}, appState.flags, obj.flags);
                  if (Array.isArray(obj.pending)) appState.pending = obj.pending;
                  if (Array.isArray(obj.choices)) appState.choices = obj.choices;
                  if (obj.forum && typeof obj.forum === 'object') appState.forum = obj.forum;
                  if (Array.isArray(obj.roster)) appState.roster = obj.roster;
                  if (obj.special && typeof obj.special === 'object') appState.special = obj.special;
                  if (obj.sync && typeof obj.sync === 'object') {
                    appState.sync = Object.assign({ lastIdx: -1, fails: 0, failFrom: -1, lastOkAt: 0 }, obj.sync, { busy: false });
                  } else {
                    try { initSyncCursor(); } catch (e) {}
                  }
                  if (obj.api && Array.isArray(obj.api.configs)) {
                    obj.api.configs.forEach(function (cfig) {
                      if (!cfig || !cfig.keyRedacted) return;
                      const old = (appState.api.configs || []).filter(function (x) { return x.id === cfig.id; })[0];
                      if (old && old.key) cfig.key = old.key;
                      delete cfig.keyRedacted;
                    });
                    appState.api = obj.api;
                  }
                  saveState();
                  try { renderAllViews(); } catch (e) { console.warn('[万界快穿面板] 导入后渲染出错', e); }
                  showToast('⬆ 导入成功');
                } catch (err) {
                  showToast('⚠️ 文件格式不对');
                }
              };
              reader.readAsText(file);
            };

            modal.querySelector('#st-wh-data-reset').onclick = function () {
              const ok = hostWin.confirm ? hostWin.confirm('确定清空面板数据？星币、任务、行囊、已通关档案都会重置（API 配置与头像保留）。') : true;
              if (!ok) return;
              const api = appState.api;
              const ui = appState.ui;
              const avatar = appState.player && appState.player.avatar;
              const scope = appState._scope;
              (Array.isArray(appState.player && appState.player.subs) ? appState.player.subs : []).forEach(function (s) {
                if (s && s.tag) uninjectQuestRisk(s.tag);
              });
              uninjectLore();
              Object.assign(appState, JSON.parse(JSON.stringify(DEFAULT_STATE)));
              delete appState.roster;
              delete appState.special;
              appState.api = api;
              appState._scope = scope;
              if (avatar) appState.player.avatar = avatar;
              appState.ui.theme = (ui.theme === 'blue' || ui.theme === 'mint' ? 'stone' : ui.theme === 'classic' ? 'pink' : (ui.theme || 'stone'));
              appState.ui.showNativeBtn = ui.showNativeBtn;
              appState.ui.showFloatBall = ui.showFloatBall;
              appState.ui.chatOnly = ui.chatOnly !== false;
              appState.ui.ballPos = ui.ballPos;
              // 重置是重置，不是回放：同步点推到当前最后一楼，别再从头抽一遍
              try { initSyncCursor(); } catch (e) {}
              saveState();
              renderAllViews();
              showToast('🗑 已重置');
            };

            // —— 雷达页上的判定条：任何人都能在这一页一眼看到「面板认为我在哪」，并一键掰回来 ——
            (function () {
              const homeBtn = modal.querySelector('#st-wh-radar-imhome');
              const instBtn = modal.querySelector('#st-wh-radar-iminst');
              if (homeBtn) homeBtn.onclick = function () {
                // 玩家说在主世界，那就存下当前这份账（别丢），再回主世界
                leaveDungeon({ discard: false });
                appState.player.status = '原主世界·待机中';
                saveState();
                try { renderAllViews(); } catch (e) {}
                showToast('已切回主世界，雷达休眠');
              };
              if (instBtn) instBtn.onclick = function () {
                const p = appState.player;
                const guess = zoneWorld() || String(p.place || '').trim() || (String(p.world || '') !== '暂未进入副本' ? String(p.world || '') : '');
                let nm = guess;
                try {
                  if (hostWin.prompt) {
                    const r = hostWin.prompt('这个副本叫什么？（填副本名，不要填地点）', guess || '');
                    if (r === null) return;
                    nm = String(r).trim();
                  }
                } catch (e) { nm = guess; }
                if (!nm) { showToast('先填一个副本名'); return; }
                enterDungeon(nm);
                showToast('已切到副本《' + nm + '》');
              };
            })();

            // —— 手动修正 ——
            (function () {
              const q = function (id) { return modal.querySelector('#' + id); };
              const instEl = q('st-wh-fix-inst');
              const worldEl = q('st-wh-fix-world');
              const saveBtn = q('st-wh-fix-save');
              const unlockBtn = q('st-wh-fix-unlock');
              const rebuildBtn = q('st-wh-rebuild');
              if (saveBtn) saveBtn.onclick = function () {
                const p = appState.player;
                const inNow = zoneMode() === 'inst';
                const wname = String((worldEl && worldEl.value) || '').trim();
                const wantInst = !!(instEl && instEl.checked) && !!wname;
                try {
                  if (wantInst && !inNow) {
                    enterDungeon(wname);
                    showToast('已切到副本《' + wname + '》');
                  } else if (wantInst && inNow && wname !== zoneWorld()) {
                    // 同一个副本里可认改名：账跟着世界编号走，改名字不丢概述与人物
                    const oldW = zoneWorld();
                    appState.zone.world = wname;
                    appState.activeWorld = wname;
                    try {
                      const oid = worldIdOf(oldW, false), nid = worldIdOf(wname, true);
                      if (oid && nid && oid !== nid && appState.loreAt && appState.loreAt[oid]) {
                        appState.loreAt[nid] = appState.loreAt[oid];
                      }
                    } catch (e) {}
                    ensureZone();
                    setPin('zoneWorld', wname);
                    saveState();
                    showToast('副本名已改为《' + wname + '》');
                  } else if (!wantInst && inNow) {
                    leaveDungeon({ discard: false });
                    showToast('已回到主世界');
                  }
                } catch (e) { console.warn('[万界快穿面板] 切换世界失败', e); }

                const applyTxt = function (id, field, label, maxLen) {
                  const el = q(id);
                  if (!el) return;
                  const v = String(el.value || '').trim().slice(0, maxLen || 120);
                  if (String(p[field] || '') === v) return;
                  p[field] = v;
                  setPin(field, v);
                };
                applyTxt('st-wh-fix-place', 'place', '所在位置', 40);
                applyTxt('st-wh-fix-scene', 'scene', '场景', 120);
                applyTxt('st-wh-fix-date', 'date', '时间', 40);
                applyTxt('st-wh-fix-quest', 'mainQuestTitle', '主线', 40);
                // 身份是一个「姓名 · 身份」的合成串，拆回两个字段
                const umEl = q('st-wh-fix-umask');
                if (umEl) {
                  const raw = String(umEl.value || '').trim();
                  const parts = raw.split(/[·・|｜]/).map(function (x) { return x.trim(); }).filter(Boolean);
                  const nm = parts[0] || '';
                  const ti = parts.slice(1).join(' ');
                  if (nm !== String(p.userMask || '') || ti !== String(p.userMaskTitle || '')) {
                    p.userMask = nm; p.userMaskTitle = ti;
                    setPin('userMask', nm); setPin('userMaskTitle', ti);
                  }
                }
                const num = function (id, field, label) {
                  const el = q(id);
                  if (!el) return;
                  const raw = String(el.value || '').trim();
                  if (!raw) return;
                  const v = Math.max(0, Math.min(100, parseInt(raw, 10) || 0));
                  if (String(p[field]) === String(v)) return;
                  p[field] = String(v);
                  setPin(field, v);
                };
                num('st-wh-fix-progress', 'mainQuestProgress');
                num('st-wh-fix-hp', 'hp');
                num('st-wh-fix-sp', 'sp');
                if (!isPlaceholder(p.mainQuestProgress)) p.mainQuestReward = p.mainQuestProgress + '/100';
                ensureZone();
                saveState();
                try { renderAllViews(); } catch (e) {}
                try { syncLoreInjection(); } catch (e) {}
                const pinned = Object.keys(appState.pins || {});
                showToast(pinned.length ? ('✅ 已保存，锁住 ' + pinned.length + ' 个字段') : '✅ 已保存');
              };
              if (unlockBtn) unlockBtn.onclick = function () {
                appState.pins = {};
                saveState();
                try { renderAllViews(); } catch (e) {}
                showToast('🔓 已全部解锁，这些字段重新跟着正文走');
              };
              if (rebuildBtn) rebuildBtn.onclick = function () {
                rebuildPanelFromChat();
              };
            })();

            // 标题栏拖拽：按下绑在本元素上（随面板销毁），移动/抬起只在全局绑一次
            installDragOnce();
            const header = modal.querySelector('#st-wh-drag-header');
            header.addEventListener('mousedown', function (e) {
              if (e.target.closest('button')) return;
              beginModalDrag(modal, e.clientX, e.clientY);
            });
            header.addEventListener('touchstart', function (e) {
              if (e.target.closest('button')) return;
              const tp = e.touches[0];
              if (tp) beginModalDrag(modal, tp.clientX, tp.clientY);
            }, { passive: true });
          }

          // —— 拖拽：一份状态，一套全局监听，切多少次档都不会叠加 ——
          let _dragModal = null, _dragOn = false, _dragSX = 0, _dragSY = 0, _dragIL = 0, _dragIT = 0;
          let _dragBound = false;
          function beginModalDrag(modal, cx, cy) {
            if (!modal) return;
            const r = modal.getBoundingClientRect();
            modal.style.transform = 'none';
            modal.style.left = r.left + 'px';
            modal.style.top = r.top + 'px';
            _dragModal = modal; _dragOn = true;
            _dragSX = cx; _dragSY = cy; _dragIL = r.left; _dragIT = r.top;
          }
          function moveModalDrag(cx, cy) {
            if (!_dragOn || !_dragModal || !_dragModal.parentNode) return;
            const nl = Math.max(10, Math.min(hostWin.innerWidth - 100, _dragIL + cx - _dragSX));
            const nt = Math.max(10, Math.min(hostWin.innerHeight - 80, _dragIT + cy - _dragSY));
            _dragModal.style.left = nl + 'px';
            _dragModal.style.top = nt + 'px';
          }
          function installDragOnce() {
            if (_dragBound) return;
            _dragBound = true;
            onDoc('mousemove', function (e) { moveModalDrag(e.clientX, e.clientY); });
            onDoc('mouseup', function () { _dragOn = false; });
            onDoc('touchmove', function (e) { const tp = e.touches[0]; if (tp) moveModalDrag(tp.clientX, tp.clientY); }, { passive: true });
            onDoc('touchend', function () { _dragOn = false; });
          }

          // ============================================================
          // 11. 打开 / 关闭
          // ============================================================
          function openPanel() {
            injectStyles();
            if (refreshScopeIfNeeded()) {
              const old = hostDoc.getElementById('st-wh-modal-wrap');
              if (old) old.remove();
            }
            const b = hostDoc.getElementById('st-wh-float-ball');
            if (b) b.classList.add('panel-open');
            syncDataFromChat();
            const modal = buildModalDOM();
            modal.classList.add('open');
            renderAllViews();
          }

          function closeModal() {
            const modal = hostDoc.getElementById('st-wh-modal-wrap');
            if (modal) modal.classList.remove('open');
            const b = hostDoc.getElementById('st-wh-float-ball');
            if (b) b.classList.remove('panel-open');
            // 关闭面板只关面板，不同步、不往输入框塞任何东西（只认手动点「立即同步」）
          }

          // 倒计时挂在世界时间上，现实里过多少分钟都跟副本无关：
// 正文的日期往前走了，限时货的剩余时间才跟着走，所以不进定时器，跟着每次同步重绘就行。

          // ============================================================
          // 12. 启动
          // ============================================================
          function cleanupHostUI() {
            try {
              if (visTimer) clearInterval(visTimer);
              if (hostWin.__stWhChoiceTimer) { clearInterval(hostWin.__stWhChoiceTimer); hostWin.__stWhChoiceTimer = null; }
              if (window.__stWhChoiceTimer) { clearInterval(window.__stWhChoiceTimer); window.__stWhChoiceTimer = null; }
              ['st-wh-modal-wrap', 'st-wh-float-ball', 'st-wh-pixel-toast', 'st-wh-choice-bar', 'st-wh-av-layer'].forEach(function (id) {
                const el = hostDoc.getElementById(id);
                if (el && el.parentNode) el.parentNode.removeChild(el);
              });
              const st = hostDoc.getElementById('st-wh-stardew-styles');
              if (st && st.parentNode) st.parentNode.removeChild(st);
              if (hostWin.__whPanelCleanup) hostWin.__whPanelCleanup();
            } catch (e) {}
          }

          injectStyles();
          createFloatBall();
          buildModalDOM();
          installSilentHook();
          installRoundTick();
          installAutoSync();
          // 重开酒馆后注入会丢，把 001 的口吻和副本设定重新挂上
          setTimeout(function () { try { syncLoreInjection(); } catch (e) {} }, 1500);
          setTimeout(function () {
            // 已有存档的档绝不动游标，否则失败积压的正文会被永久跳过
            try { resetSyncCursorIfFresh(); } catch (e) {}
            try { updateSyncWarn(); } catch (e) {}
            try {
              const cfg2 = getActiveApi();
              if (!cfg2 || !cfg2.base || !cfg2.key || !cfg2.model) {
                console.log('[万界快穿面板] 副 API 未配置：面板不会自动更新');
              }
            } catch (e) {}
          }, 1500);

          try {
            var _whBtnReg = null;
            try { if (typeof eventOnButton === 'function') _whBtnReg = eventOnButton; } catch (e) {}
            if (!_whBtnReg) { try { if (typeof hostWin.eventOnButton === 'function') _whBtnReg = hostWin.eventOnButton; } catch (e) {} }
            if (!_whBtnReg) { try { if (typeof window !== 'undefined' && window.eventOnButton) _whBtnReg = window.eventOnButton; } catch (e) {} }
            if (_whBtnReg) {
              _whBtnReg('🧭 快穿面板', function () { openPanel(); });
            } else {
              try { console.warn('[万界快穿面板] 未检测到 eventOnButton，脚本按钮入口不可用（悬浮球仍可使用）'); } catch (e) {}
            }
          } catch (e) {}

          let visTimer = null;
          let _lastChatVisible = null;
          try {
            visTimer = hostWin.setInterval(function () {
              if (!appState.ui.showFloatBall) return;
              if (!appState.ui.chatOnly) return;
              const vis = isChatView();
              if (vis === _lastChatVisible) return;
              _lastChatVisible = vis;
              applyEntryVisibility();
            }, 1500);
          } catch (e) {}
          try {
            onDoc('visibilitychange', function () { applyEntryVisibility(); });
          } catch (e) {}

          try {
            window.addEventListener('pagehide', cleanupHostUI);
            window.addEventListener('unload', cleanupHostUI);
          } catch (e) {}
          try {
            const EV = hostWin.tavern_events || {};
            ['SCRIPT_UNLOADED', 'SCRIPT_UNLOAD', 'SCRIPT_DISABLED'].forEach(function (n) {
              if (EV[n] && typeof hostWin.eventOn === 'function') {
                hostWin.eventOn(EV[n], function () { cleanupHostUI(); });
              }
            });
          } catch (e) {}

          try { syncNativeEntry(true); } catch (e) {}

          // ============================================================
          // v0.5.0 · 正则退役
          // 正文不再输出数据块，躲猫猫的那条正则也就没用了。
          // 旧版本自动写进设置的条目，这里只按 id / 名称清掉；
          // 只删我们自己的那一条，玩家自己的正则一条都不动。
          // ============================================================
          const WH_REGEX_ID = 'st-wh-panel-hide';
          const WH_REGEX_NAME = '万界快穿像素交互面板';

          function isOurRegex(x) {
            if (!x) return false;
            // 只认自己留下的指纹：固定 id，或旧版本写入时打的 scriptName。
            // 不再按 findRegex 包含 <wh_panel> 判断，免得把玩家自己写的同类正则一起删掉。
            if (String(x.id || '') === WH_REGEX_ID) return true;
            if (x.scriptName === WH_REGEX_NAME) return true;
            return false;
          }

          function retireWhRegex() {
            try {
              const stc = (hostWin.SillyTavern && typeof hostWin.SillyTavern.getContext === 'function')
                ? hostWin.SillyTavern.getContext() : null;
              if (!stc) return;
              let list = null;
              try {
                if (stc.extensionSettings && Array.isArray(stc.extensionSettings.regex)) list = stc.extensionSettings.regex;
              } catch (e) {}
              if (!Array.isArray(list)) {
                try {
                  if (hostWin.power_user && Array.isArray(hostWin.power_user.regex)) list = hostWin.power_user.regex;
                } catch (e) {}
              }
              if (!Array.isArray(list)) return;
              const before = list.length;
              const kept = list.filter(function (x) { return !isOurRegex(x); });
              if (kept.length === before) return;
              // 就地改原数组（extensionSettings.regex 是引用），再把引用指过去，两条路都走一遍
              list.length = 0;
              kept.forEach(function (x) { list.push(x); });
              try {
                if (stc.extensionSettings && Array.isArray(stc.extensionSettings.regex)) stc.extensionSettings.regex = list;
                if (hostWin.power_user && Array.isArray(hostWin.power_user.regex) && hostWin.power_user.regex !== list) {
                  const pl = hostWin.power_user.regex;
                  const pk = pl.filter(function (x) { return !isOurRegex(x); });
                  pl.length = 0;
                  pk.forEach(function (x) { pl.push(x); });
                }
              } catch (e) {}
              try { if (stc.saveSettingsDebounced) stc.saveSettingsDebounced(); } catch (e) {}
              console.log('[万界快穿面板] 已移除旧版隐藏面板正则，正文不再需要它');
            } catch (e) {}
          }

          setTimeout(retireWhRegex, 1500);
          setTimeout(retireWhRegex, 6000);

          hostWin.openWorldHopModal = openPanel;

          // 对外只开一个口子：出问题时在控制台敲 __wanjie.get() 就能看到面板到底记了什么、
          // 判定是谁下的、锚在哪一楼。没有它，玩家和作者都只能对着面板猜。
          try {
            hostWin.__wanjie = {
              ver: VER,
              get: function () {
                const s = ensureSyncState();
                return {
                  scope: appState._scope,
                  zone: JSON.parse(JSON.stringify(ensureZone())),
                  inst: zoneMode() === 'inst',
                  world: zoneWorld(),
                  player: JSON.parse(JSON.stringify(appState.player)),
                  pins: JSON.parse(JSON.stringify(appState.pins || {})),
                  sync: {
                    lastIdx: s.lastIdx, lastOkAt: s.lastOkAt, fails: s.fails,
                    snapFloor: s._snapFloor, snapSig: s._snapSig, orphan: !!s.orphan,
                    snapshots: s.floorSnap ? Object.keys(s.floorSnap).length : 0,
                    source: (function () { try { chatSegments(); return chatSegments._src; } catch (e) { return 'none'; } })(),
                    log: (s.log || []).slice(-5)
                  }
                };
              },
              floors: function () { return chatSegments(); },
              parse: function (t) { try { return extractJson(String(t || '')); } catch (e) { return null; } },
              forumAdd: function (list) { return forumAddPosts(list); },
              loreAt: function (k, v) {
                if (!appState.loreAt) appState.loreAt = {};
                if (k === undefined) return JSON.parse(JSON.stringify(appState.loreAt));
                appState.loreAt[String(k)] = v;
                return true;
              },
              forumPosts: function () { return JSON.parse(JSON.stringify(forumState().posts || [])); },
              pin: function (f, v) { setPin(f, v); saveState(); return true; },
              set: function (f, v) { appState.player[f] = v; saveState(); return true; },
              unpin: function (f) { const r = clearPin(f); saveState(); return r; },
              heal: function () { return selfHealInstanceFlag(); },
              migrate: function () { return migrateLegacyInstance(); },
              forceLegacy: function (w) {
                appState.zone = { mode: 'inst', world: String(w || ''), since: -1, by: 'legacy' };
                appState.player.inst = true;
                appState.player.world = String(w || '');
                appState.activeWorld = String(w || '');
                return true;
              },
              enter: function (n) { return enterDungeon(n); },
              leave: function (o) { return leaveDungeon(Object.assign({ settle: true }, o || {})); },
              sync: function () { return autoSync({ manual: true }); },
              reconcile: function () { return reconcileToFloors(chatSegments()); },
              setApi: function (cfg) {
                appState.api = { configs: [Object.assign({ id: 'test', name: 'test' }, cfg || { base: 'http://x/v1', key: 'k', model: 'm' })], activeId: 'test' };
                return true;
              },
              feed: function (obj, o) { return autoSync(Object.assign({ manual: true, force: 8, _mockReply: obj }, o || {})); },
              rebuild: function () { return rebuildPanelFromChat(); },
              reset: function () {
                const s = ensureSyncState();
                s.lastIdx = -1; s.seen = []; s.floorSnap = {}; s._snapSig = ''; s.orphan = false;
                saveState();
                return true;
              }
            };
          } catch (e) {}

          console.log('[万界快穿面板] v' + VER + ' 正文纯净·副 API 抽取·逐段增量');
        })();

      })();
    } catch (e) {
      console.error('[万界快穿面板] 启动失败：', e);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
