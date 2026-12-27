/**
 * DSH Side Chat — Client 半体。
 * 侧边面板 + 会话标题栏右侧入口按钮；1s 轮询 Host 状态；
 * openSignal 变化（/side 命令创建）时自动打开面板。
 *
 * 结构（重构后）：
 *   PANEL_CSS                —— 全部样式（主题变量，尊重 reduced-motion）
 *   createPanelStore()       —— open/minimized 状态发布订阅（toggle 与面板共享）
 *   createMarkdownRenderer() —— 轻量 Markdown 渲染（纯 React 元素，防 XSS，链接协议白名单）
 *   apply()                  —— 装配层：store → 渲染器 → 样式 → 组件 → Slot 注册
 * 本文件即动态 Cordis 插件源码：以函数体格式加载（顶层 return 插件对象）。
 */

const PANEL_CSS = `
#dsh-sidechat-toggle{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;cursor:pointer;background:none;border:none;color:var(--dsw-alias-label-secondary);font-size:14px;border-radius:8px}
#dsh-sidechat-toggle:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
#dsh-sidechat-toggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
#dsh-sidechat-panel{position:fixed;top:max(12px,var(--dsh-frame-overlay-top,12px));right:12px;bottom:12px;width:380px;max-width:calc(100vw - 24px);min-width:min(300px,calc(100vw - 24px));z-index:1200;pointer-events:auto;-webkit-app-region:no-drag;box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter);color:var(--dsw-alias-label-primary);border:0;border-radius:var(--dsw-radius-lg);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);font-size:13px;animation:dsh-sc-in .18s ease-out}
.dsh-sc-resizer{position:absolute;left:0;top:0;bottom:0;width:6px;cursor:ew-resize;touch-action:none;z-index:5}
.dsh-sc-resizer:hover{background:var(--dsw-alias-border-l1)}
.dsh-sc-resizer.dragging{background:var(--dsw-alias-brand-primary)}
#dsh-sidechat-panel.dragging{user-select:none}
#dsh-sidechat-panel :is(button,input,a,[role=button]){-webkit-app-region:no-drag}
/* 官方右侧栏里的形态：一列页面，不是浮在页面上的卡片（与右栏自己的底色/字号一致）。 */
.dsh-sc-tabbody{display:flex;flex-direction:column;height:100%;min-width:0;min-height:0;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.dsh-sc-tabbody .dsh-sc-head{padding:4px 10px;min-height:38px;box-sizing:border-box;border-color:var(--dsw-alias-border-l4,var(--dsw-alias-border-l1))}
.dsh-sc-tabbody .dsh-sc-msg{padding:12px 12px}
.dsh-sc-tabbody .dsh-sc-list{max-height:36%}
.dsh-sc-draft-tools{display:flex;flex:none;align-self:flex-end;gap:2px;padding:4px 8px}
.dsh-sc-draft-tools .dsh-sc-btn{width:28px;padding:0}
.dsh-sc-draft-empty{position:absolute;inset:0 0 110px;display:grid;place-content:center;justify-items:center;gap:6px;padding:8px 16px;text-align:center;color:var(--dsw-alias-label-secondary);pointer-events:none}
.dsh-sc-draft-empty strong{font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary)}
.dsh-sc-draft-note{margin:0 6px 6px;color:var(--dsw-alias-label-secondary);font-size:12px}
.dsh-sc-pill{position:fixed;right:12px;bottom:16px;z-index:1200;pointer-events:auto;-webkit-app-region:no-drag;display:flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter);color:var(--dsw-alias-label-primary);border:0;--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);cursor:pointer;font-size:12px;font-weight:500;animation:dsh-sc-in .15s ease-out}
.dsh-sc-pill:hover{color:var(--dsw-alias-brand-primary)}
.dsh-sc-pill-count{color:var(--dsw-alias-label-tertiary);font-weight:400}
@keyframes dsh-sc-in{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}}
#dsh-sidechat-panel *{box-sizing:border-box}

/* ---------- head：标题区 + 控件区分层；控件统一 26px 高、8px 圆角 ---------- */
.dsh-sc-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);flex:none}
.dsh-sc-head-title{font-size:13px;line-height:20px;flex:1 1 48px;display:flex;flex-direction:column;gap:2px;min-width:0}
.dsh-sc-head-name{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:600}
.dsh-sc-head-chat{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-sc-head-sub{color:var(--dsw-alias-label-tertiary);font-size:11px;font-weight:400;line-height:1.3}
.dsh-sc-section-label{color:var(--dsw-alias-label-secondary)}
.dsh-sc-btn svg,.dsh-sc-options-toggle svg,.dsh-sc-item-open svg,#dsh-sidechat-toggle svg,.dsh-sc-rename svg{display:block;flex:none}
.dsh-sc-btn.dsh-sc-new{height:28px;font-size:13px;padding:0 7px}
.dsh-sc-back,.dsh-sc-btn.dsh-sc-icon{width:28px;height:28px;padding:0}

/* ---------- 按钮：次要 = 透明底 + hover 浅底；主要 = 品牌色实底 ---------- */
.dsh-sc-btn{box-sizing:border-box;flex:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:28px;padding:0 10px;cursor:pointer;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:var(--dsw-radius-sm,6px);font:inherit;font-size:12px;line-height:1;white-space:nowrap;transition:background .12s ease,color .12s ease,border-color .12s ease}
.dsh-sc-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dsh-sc-btn:active:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.dsh-sc-btn:disabled{opacity:.45;cursor:default}
.dsh-sc-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-sc-head>.dsh-sc-btn:not(.primary):not(.dsh-sc-back):not(.dsh-sc-new){width:28px;padding:0;font-size:13px}
.dsh-sc-btn:disabled{color:var(--dsw-alias-label-tertiary)}
.dsh-sc-head>.dsh-sc-btn.wide:not(.primary):not(.dsh-sc-back){width:auto;padding:0 8px;font-size:13px}
.dsh-sc-btn.primary{height:26px;padding:0 12px;background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-color);font-weight:500}
.dsh-sc-btn.primary:hover:not(:disabled){filter:brightness(1.08);background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-color)}
.dsh-sc-select{flex:none;height:26px;min-width:0;max-width:150px;box-sizing:border-box;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:0 4px 0 8px;font:inherit;font-size:12px;cursor:pointer;outline:none;transition:border-color .12s ease}
.dsh-sc-select:hover{border-color:var(--dsw-alias-border-l2)}
.dsh-sc-select:focus{border-color:var(--dsw-alias-brand-primary)}
.dsh-sc-select-effort{max-width:92px}

/* ---------- 思考过程 ---------- */
.dsh-sc-think{margin:0 0 6px;border-left:2px solid var(--dsw-alias-border-l1);padding-left:8px}
.dsh-sc-think summary{cursor:pointer;color:var(--dsw-alias-label-tertiary);font-size:11.5px;outline:none;line-height:1.6}
.dsh-sc-think summary:hover{color:var(--dsw-alias-label-secondary)}
.dsh-sc-think-body{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;white-space:pre-wrap;line-height:1.5;max-height:240px;overflow-y:auto}

/* ---------- 列表页：卡片式条目 ---------- */
.dsh-sc-listpage{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;padding:4px 8px 12px}
.dsh-sc-options{flex:none;padding:0 4px}
.dsh-sc-options-toggle{list-style:none;display:flex;align-items:center;gap:6px;min-height:28px;padding:0 5px;color:var(--dsw-alias-label-secondary);cursor:pointer;border-radius:var(--dsw-radius-sm,6px);font-size:12px}
.dsh-sc-options-toggle::-webkit-details-marker{display:none}
.dsh-sc-options-toggle:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sc-options[open] .dsh-sc-options-toggle svg{transform:rotate(90deg)}
.dsh-sc-option-value{margin-inline-start:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary)}
.dsh-sc-option-fields{display:flex;flex-wrap:wrap;gap:8px;min-width:0;margin:0;padding:6px 6px 10px;border:0}
.dsh-sc-option-fields label{display:flex;flex:1 1 100px;min-width:0;flex-direction:column;gap:3px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.dsh-sc-option-fields .dsh-sc-select{width:100%;max-width:none;height:28px}
.dsh-sc-options-toggle:focus-visible,.dsh-sc-item-open:focus-visible,.dsh-sc-rename:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));outline-offset:-2px}
.dsh-sc-list-empty{flex:1;min-height:132px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:16px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.dsh-sc-list-empty strong{font-size:14px;font-weight:500;color:var(--dsw-alias-label-primary)}
.dsh-sc-native{position:relative;flex:1;min-height:0;display:flex;width:100%;min-width:0}
/* ---------- 设置页 ---------- */
.dsh-sc-set{flex:1;min-height:0;overflow-y:auto;padding:12px 12px 18px;display:flex;flex-direction:column;gap:12px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 35%,transparent) transparent}
.dsh-sc-card{flex:none;padding:6px 0 14px;border-bottom:1px solid var(--dsw-alias-border-l4,var(--dsw-alias-border-l1))}.dsh-sc-card:last-child{border-bottom:0}
.dsh-sc-card-title{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);margin:0 0 3px}
.dsh-sc-card-sub{font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-tertiary);margin:0}
.dsh-sc-switchrow{display:flex;align-items:center;gap:12px;cursor:pointer;user-select:none}
.dsh-sc-switchrow-text{flex:1;min-width:0}
.dsh-sc-switchrow-name{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-sc-switch{appearance:none;-webkit-appearance:none;flex:none;box-sizing:border-box;width:36px;height:20px;margin:0;border-radius:999px;position:relative;cursor:pointer;background:var(--dsw-alias-border-l3);transition:background .16s ease;outline:none}
.dsh-sc-switch::after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb);transition:transform .16s ease}
.dsh-sc-switch:checked{background:var(--dsw-alias-brand-primary)}
.dsh-sc-switch:checked::after{transform:translateX(16px);background:var(--dsw-alias-label-primary-foreground)}
.dsh-sc-switch:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-sc-field{margin-top:13px}
.dsh-sc-field-label{display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary);margin-bottom:7px}
.dsh-sc-field-label small{font-size:11px;font-weight:400;color:var(--dsw-alias-label-tertiary)}
.dsh-sc-opts{display:flex;flex-wrap:wrap;gap:6px}
.dsh-sc-opt{box-sizing:border-box;height:26px;padding:0 11px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;transition:background .12s ease,border-color .12s ease,color .12s ease}
.dsh-sc-opt:hover{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.dsh-sc-opt.on{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}
.dsh-sc-opt:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dsh-sc-field-input{box-sizing:border-box;width:100%;height:30px;padding:0 10px;margin-bottom:7px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;outline:none;transition:border-color .12s ease}
.dsh-sc-field-input:focus{border-color:var(--dsw-alias-brand-primary)}
.dsh-sc-set-select{box-sizing:border-box;width:100%;height:32px;margin-top:11px;padding:0 8px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12.5px;cursor:pointer;outline:none}
.dsh-sc-set-select:hover{border-color:var(--dsw-alias-border-l2)}
.dsh-sc-set-select:focus{border-color:var(--dsw-alias-brand-primary)}
.dsh-sc-editor{margin-top:12px;padding:10px 0;border-block:1px solid var(--dsw-alias-border-l4,var(--dsw-alias-border-l1))}
.dsh-sc-editor-name{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);word-break:break-all}
.dsh-sc-editor-sub{font-size:11px;color:var(--dsw-alias-label-tertiary);margin-top:1px}
.dsh-sc-editor-actions{display:flex;justify-content:flex-end;gap:6px;margin-top:14px}
.dsh-sc-mlist{display:flex;flex-direction:column;gap:6px;margin-top:12px}
.dsh-sc-mrow{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:var(--dsw-radius-md,8px)}
.dsh-sc-mrow:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sc-mrow-main{flex:1;min-width:0}
.dsh-sc-mrow-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-sc-mrow-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
.dsh-sc-mrow-btn{flex:none;height:24px;padding:0 8px;border-radius:7px;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;cursor:pointer}
.dsh-sc-mrow-btn:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-sc-mrow-btn.danger:hover{color:var(--dsw-alias-state-error-primary)}
.dsh-sc-set-empty{margin-top:12px;padding:14px 10px;text-align:center;white-space:pre-line;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-tertiary)}
.dsh-sc-native-loading{flex:1;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary);font-size:12px}
.dsh-sc-list{max-height:34%;overflow-y:auto;border-bottom:1px solid var(--dsw-alias-border-l1);padding:6px;display:flex;flex-direction:column;gap:2px;flex:none;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 35%,transparent) transparent}
.dsh-sc-listpage .dsh-sc-list{max-height:none;overflow:visible;border:0;padding:0;margin-top:4px;gap:2px}
.dsh-sc-item{display:flex;align-items:center;gap:2px;min-height:44px;padding:0 4px 0 0;border-radius:var(--dsw-radius-md,8px)}
.dsh-sc-item:hover,.dsh-sc-item.sel{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sc-item-open{display:flex;align-items:center;gap:8px;flex:1;min-width:0;min-height:44px;padding:4px 6px 4px 9px;border:0;border-radius:inherit;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;text-align:start;cursor:pointer}
.dsh-sc-item-title{display:flex;flex:1;min-width:0;flex-direction:column}
.dsh-sc-item-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px;line-height:20px;color:var(--dsw-alias-label-primary)}
.dsh-sc-item-preview{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:16px}
.dsh-sc-rename{flex:none;width:28px;height:28px;display:inline-flex;align-items:center;justify-content:center;background:transparent;border:0;border-radius:var(--dsw-radius-sm,6px);color:var(--dsw-alias-label-secondary);cursor:pointer}
@media (hover:hover){.dsh-sc-rename{opacity:0}.dsh-sc-item:hover .dsh-sc-rename,.dsh-sc-item:focus-within .dsh-sc-rename{opacity:1}}
.dsh-sc-rename:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sc-rename-input{box-sizing:border-box;flex:1;min-width:0;height:28px;margin:0 5px;font:inherit;font-size:14px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary));border-radius:var(--dsw-radius-sm,6px)}
.dsh-sc-chip{flex:none;display:inline-flex;align-items:center;gap:5px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.dsh-sc-chip.error{color:var(--dsw-alias-state-error-primary)}
.dsh-sc-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary);flex:none}
.dsh-sc-dot.running{background:var(--dsw-alias-brand-primary);animation:dsh-sc-pulse 1.2s ease-in-out infinite}
.dsh-sc-dot.error{background:var(--dsw-alias-state-error-primary)}
@keyframes dsh-sc-pulse{0%,100%{opacity:.35;transform:scale(.85)}50%{opacity:1;transform:scale(1.15)}}

/* ---------- 消息区：气泡收敛，时间戳弱化 ---------- */
.dsh-sc-msg{padding:12px 14px;overflow-y:auto;flex:1;min-height:0;display:flex;flex-direction:column;gap:12px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-tertiary) 35%,transparent) transparent}
.dsh-sc-row{display:flex;flex-direction:column;max-width:88%;min-width:0}
.dsh-sc-row.user{align-self:flex-end;align-items:flex-end}
.dsh-sc-row.assistant{align-self:flex-start;align-items:flex-start}
.dsh-sc-meta{display:flex;align-items:center;gap:6px;font-size:11px;line-height:1.2;color:var(--dsw-alias-label-tertiary);margin-bottom:4px;padding:0 4px}
.dsh-sc-fold{font-size:11px}
.dsh-sc-bubble{padding:8px 12px;border-radius:12px;max-width:100%;white-space:pre-wrap;word-break:break-word;line-height:1.55;font-size:13px}
.dsh-sc-bubble>:first-child{margin-top:0}
.dsh-sc-bubble>:last-child{margin-bottom:0}
.dsh-sc-bubble p{margin:4px 0}
.dsh-sc-bubble h1,.dsh-sc-bubble h2,.dsh-sc-bubble h3,.dsh-sc-bubble h4,.dsh-sc-bubble h5,.dsh-sc-bubble h6{font-size:13.5px;line-height:1.4;margin:8px 0 4px;font-weight:600}
.dsh-sc-bubble ul,.dsh-sc-bubble ol{margin:4px 0;padding-left:18px}
.dsh-sc-bubble li{margin:2px 0}
.dsh-sc-bubble li::marker{color:var(--dsw-alias-label-tertiary)}
.dsh-sc-bubble blockquote{margin:6px 0;padding:1px 0 1px 10px;border-left:2px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.dsh-sc-bubble hr{border:none;border-top:1px solid var(--dsw-alias-border-l1);margin:8px 0}
.dsh-sc-bubble a{color:var(--dsw-alias-brand-primary);text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 40%,transparent);text-underline-offset:2px}
.dsh-sc-bubble code{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);border-radius:4px;padding:1px 5px;font-size:12px}
.dsh-sc-bubble pre{background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:8px 10px;overflow-x:auto;font-size:12px;margin:6px 0;line-height:1.5;scrollbar-width:thin}
.dsh-sc-bubble pre code{background:none;border:none;padding:0;font-size:12px}
.dsh-sc-row.user .dsh-sc-meta{justify-content:flex-end}
.dsh-sc-row.user .dsh-sc-bubble{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-color);border-bottom-right-radius:4px}
.dsh-sc-row.user .dsh-sc-bubble code{background:color-mix(in srgb,var(--dsw-alias-label-on-color) 18%,transparent)}
.dsh-sc-row.user .dsh-sc-bubble a{color:var(--dsw-alias-label-on-color);text-decoration-color:currentColor}
.dsh-sc-row.assistant .dsh-sc-bubble{background:var(--dsw-alias-bg-layer-2);border-bottom-left-radius:4px}
.dsh-sc-folded{max-height:72px;overflow:hidden;color:var(--dsw-alias-label-secondary)}

/* ---------- 步骤与费用：轻量、弱化 ---------- */
.dsh-sc-trace{margin:0 0 4px;border-left:2px solid var(--dsw-alias-border-l1);padding:2px 0 2px 10px;display:flex;flex-direction:column;gap:2px}
.dsh-sc-trace-head{display:flex;align-items:center;gap:6px;height:20px;font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
.dsh-sc-trace-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary);flex:none}
.dsh-sc-trace-dot.running{background:var(--dsw-alias-brand-primary);animation:dsh-sc-pulse 1.2s ease-in-out infinite}
.dsh-sc-trace-count{margin-left:auto;color:var(--dsw-alias-label-tertiary);font-size:10px}
.dsh-sc-clickable{cursor:pointer}
.dsh-sc-clickable:hover{color:var(--dsw-alias-label-secondary)}
.dsh-sc-trace-row{display:flex;gap:6px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-tertiary)}
.dsh-sc-trace-kind{flex:none;color:var(--dsw-alias-label-tertiary);opacity:.8}
.dsh-sc-trace-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
.dsh-sc-trace-row.result .dsh-sc-trace-text{color:var(--dsw-alias-label-tertiary)}
#dsh-sidechat-toggle{position:relative}
.dsh-sc-toggle-badge{position:absolute;top:-2px;right:-2px;min-width:14px;height:14px;border-radius:7px;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-color);font-size:9px;line-height:14px;text-align:center;padding:0 3px}
.dsh-sc-question{margin:2px 0 10px;padding:8px 10px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent);display:flex;flex-direction:column;gap:5px}
.dsh-sc-question-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dsh-sc-question-text{font-size:12.5px;line-height:1.5;color:var(--dsw-alias-label-primary);white-space:pre-wrap}
.dsh-sc-question-options{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}
.dsh-sc-question-option{font-size:11px;padding:2px 8px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}
.dsh-sc-question-hint{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.dsh-sc-q-item{display:flex;flex-direction:column;gap:5px;margin-top:2px}
.dsh-sc-q-detail{font-size:11.5px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap}
.dsh-sc-q-option{cursor:pointer;font:inherit;font-size:11.5px;padding:3px 10px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);transition:background .12s,border-color .12s,color .12s}
.dsh-sc-q-option:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}
.dsh-sc-q-option.active{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-color)}
.dsh-sc-q-custom{font:inherit;font-size:12px;padding:5px 8px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);outline:none}
.dsh-sc-q-custom:focus{border-color:var(--dsw-alias-brand-primary)}
.dsh-sc-question-actions{display:flex;justify-content:flex-end;margin-top:2px}
.dsh-sc-usage{display:flex;gap:10px;justify-content:flex-end;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary);flex:none;padding:0 2px}

/* ---------- 空态 / 提示 / 错误 ---------- */
.dsh-sc-empty{color:var(--dsw-alias-label-tertiary);text-align:center;margin:auto;padding:0 16px;line-height:1.7;font-size:12px;white-space:pre-line}
.dsh-sc-empty b{color:var(--dsw-alias-label-primary);font-weight:600}
.dsh-sc-error{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);border-radius:8px;margin:0 12px 8px;padding:6px 10px;font-size:12px;line-height:1.4;flex:none}
.dsh-sc-notice{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border-radius:8px;margin:0 12px 8px;padding:6px 10px;font-size:12px;line-height:1.4;flex:none}

/* ---------- 底部：分隔线 + 次要按钮 + 输入区 ---------- */
.dsh-sc-foot{border-top:1px solid var(--dsw-alias-border-l1);padding:8px 12px 10px;display:flex;flex-direction:column;gap:6px;flex:none}
.dsh-sc-actions{display:flex;gap:6px}
.dsh-sc-actions .dsh-sc-btn{flex:1;border-color:var(--dsw-alias-border-l1)}
.dsh-sc-actions .dsh-sc-btn:hover:not(:disabled){border-color:var(--dsw-alias-border-l2)}
.dsh-sc-input{display:flex;gap:6px;align-items:center}
.dsh-sc-input input{flex:1;height:32px;box-sizing:border-box;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:0 10px;font:inherit;font-size:13px;outline:none;min-width:0;transition:border-color .12s ease,box-shadow .12s ease}
.dsh-sc-input input:hover{border-color:var(--dsw-alias-border-l2)}
.dsh-sc-input input:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent)}
.dsh-sc-input input::placeholder{color:var(--dsw-alias-label-tertiary)}
.dsh-sc-input .dsh-sc-btn.primary{height:32px;padding:0 14px;border-radius:10px}
.dsh-sc-hint{font-size:11px;color:var(--dsw-alias-label-tertiary);text-align:center}

/* ---------- 滚动条：细、暗色下不突兀 ---------- */
#dsh-sidechat-panel ::-webkit-scrollbar,.dsh-sc-tabbody ::-webkit-scrollbar{width:6px;height:6px}
#dsh-sidechat-panel ::-webkit-scrollbar-track,.dsh-sc-tabbody ::-webkit-scrollbar-track{background:transparent}
#dsh-sidechat-panel ::-webkit-scrollbar-thumb,.dsh-sc-tabbody ::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 30%,transparent);border-radius:999px;border:2px solid transparent;background-clip:padding-box}
#dsh-sidechat-panel ::-webkit-scrollbar-thumb:hover,.dsh-sc-tabbody ::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--dsw-alias-label-tertiary) 55%,transparent);background-clip:padding-box}

@media (prefers-reduced-motion:reduce){
  #dsh-sidechat-panel{animation:none}
  .dsh-sc-dot.running,.dsh-sc-trace-dot.running{animation:none}
}

`

/**
 * 每主会话已见过的 openSignal（模块级，跨 ⤳ 按钮组件重挂载保持）：
 * 只响应「信号增长」自动开面板；换会话/刷新页面首次挂载只记基线、不弹面板。
 * （配合 Host 按主会话计数，修复「换一个对话面板就自动打开」B6）
 */
const lastOpenSignals = new Map()

    // 已归档的侧对话 id（localStorage）：重启恢复时传给宿主跳过它们
    const readArchivedIds = () => {
      try {
        const raw = window.localStorage && window.localStorage.getItem('dsh-sidechat-archived')
        const list = raw ? JSON.parse(raw) : []
        return Array.isArray(list) ? list.filter((id) => typeof id === 'string').slice(-400) : []
      } catch (err) {
        return []
      }
    }
    // 自动隐藏（localStorage，默认开）：开 = 侧对话归档藏起来；关 = 留在会话列表里，原生输入框直接可用
    const readAutoHide = () => {
      try {
        return !(window.localStorage && window.localStorage.getItem('dsh-sidechat-autohide') === '0')
      } catch (err) {
        return true
      }
    }
    const writeAutoHide = (value) => {
      try {
        if (window.localStorage) window.localStorage.setItem('dsh-sidechat-autohide', value ? '1' : '0')
      } catch (err) {
        // 存不下就算了
      }
    }
    // 按模型参数（localStorage）：{ 'provider::model': { effort?: string, maxTokens?: number } }
    const cleanModelParams = (raw) => {
      const out = {}
      if (!raw || typeof raw !== 'object') return out
      for (const key of Object.keys(raw).slice(0, 200)) {
        const item = raw[key]
        if (!item || typeof item !== 'object' || key.indexOf('::') <= 0) continue
        const entry = {}
        if (typeof item.effort === 'string' && item.effort) entry.effort = item.effort.slice(0, 40)
        if (Number.isSafeInteger(item.maxTokens) && item.maxTokens > 0 && item.maxTokens <= 10000000) entry.maxTokens = item.maxTokens
        if (entry.effort || entry.maxTokens) out[key] = entry
      }
      return out
    }
    const readModelParams = () => {
      try {
        const raw = window.localStorage && window.localStorage.getItem('dsh-sidechat-modelparams')
        return cleanModelParams(raw ? JSON.parse(raw) : {})
      } catch (err) {
        return {}
      }
    }
    const writeModelParams = (value) => {
      try {
        if (window.localStorage) window.localStorage.setItem('dsh-sidechat-modelparams', JSON.stringify(cleanModelParams(value)))
      } catch (err) {
        // 存不下就算了
      }
    }
    // 原生对话组件失败过一次就整段运行期退回自绘视图
    let nativeBroken = false
    const rememberArchivedId = (id) => {
      try {
        if (!window.localStorage || typeof id !== 'string') return
        const list = readArchivedIds().filter((x) => x !== id)
        list.push(id)
        window.localStorage.setItem('dsh-sidechat-archived', JSON.stringify(list.slice(-400)))
      } catch (err) {
        // 存不下就算了：最多重启后又恢复出来
      }
    }

/** 面板开关/最小化状态 store（发布订阅），供 toggle 按钮与面板共享。 */
function createPanelStore() {
  let open = false
  let minimized = false
  const listeners = new Set()
  function emit() {
    for (const fn of Array.from(listeners)) {
      try {
        fn()
      } catch (err) {
        console.error('[side-chat] listener 异常', err)
      }
    }
  }
  return {
    getOpen: () => open,
    getMinimized: () => minimized,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    setOpen(value) {
      open = value
      if (value) minimized = false
      emit()
    },
    setMinimized(value) {
      if (minimized === value) return
      minimized = value
      if (value) open = true
      emit()
    },
  }
}

/**
 * timer 服务缺失时的回退实现：npm 静态安装路径没有 client 端 timer 服务
 * （cordis-plugin-timer 无 client 半体），动态插件路径有该服务、不会走到这里。
 * 返回的 interval 与 cordis timer 同形：注册回调、返回取消函数。
 */
function createTimerFallback() {
  return {
    interval(callback, ms) {
      const id = setInterval(callback, ms)
      return () => clearInterval(id)
    },
  }
}

/**
 * 轻量 Markdown 渲染器（纯 React 元素，无 innerHTML，防 XSS）。
 * 链接仅允许 http/https/mailto 协议（B1 修复），其余降级为原文。
 * @param {object} React
 */
function createMarkdownRenderer(React) {
  const SAFE_LINK = /^(https?:|mailto:)/i

  function renderInline(text, keyBase) {
    const nodes = []
    const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]]+\]\([^)\s]+\))/g
    let last = 0
    let i = 0
    let m
    while ((m = pattern.exec(text))) {
      if (m.index > last) nodes.push(React.createElement('span', { key: keyBase + '-t' + (i++) }, text.slice(last, m.index)))
      if (m[1]) {
        nodes.push(React.createElement('code', { key: keyBase + '-c' + (i++) }, m[1].slice(1, -1)))
      } else if (m[2]) {
        nodes.push(React.createElement('strong', { key: keyBase + '-b' + (i++) }, m[2].slice(2, -2)))
      } else if (m[3]) {
        nodes.push(React.createElement('em', { key: keyBase + '-i' + (i++) }, m[3].slice(1, -1)))
      } else if (m[4]) {
        const mm = m[4].match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)
        if (mm && SAFE_LINK.test(mm[2])) {
          nodes.push(React.createElement('a', {
            key: keyBase + '-a' + (i++),
            href: mm[2],
            target: '_blank',
            rel: 'noreferrer',
          }, mm[1]))
        } else if (mm) {
          // 协议不在白名单内：不渲染为可点击链接，按原文显示
          nodes.push(React.createElement('span', { key: keyBase + '-t' + (i++) }, m[4]))
        }
      }
      last = m.index + m[0].length
    }
    if (last < text.length) nodes.push(React.createElement('span', { key: keyBase + '-t' + (i++) }, text.slice(last)))
    return nodes
  }

  function renderMarkdown(text, keyBase) {
    const lines = String(text).split('\n')
    const blocks = []
    let i = 0
    let key = 0
    while (i < lines.length) {
      const line = lines[i]
      const fence = line.match(/^```(\w*)\s*$/)
      if (fence) {
        const buf = []
        i += 1
        while (i < lines.length && !/^```/.test(lines[i])) {
          buf.push(lines[i])
          i += 1
        }
        i += 1
        blocks.push(React.createElement('pre', { key: keyBase + '-b' + (key++) },
          React.createElement('code', { className: fence[1] ? 'language-' + fence[1] : null }, buf.join('\n'))))
        continue
      }
      const heading = line.match(/^(#{1,6})\s+(.*)$/)
      if (heading) {
        const tag = 'h' + Math.min(heading[1].length, 6)
        blocks.push(React.createElement(tag, { key: keyBase + '-b' + (key++) }, renderInline(heading[2], keyBase + '-b' + key)))
        i += 1
        continue
      }
      if (/^\s*>\s?/.test(line)) {
        const buf = []
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          buf.push(lines[i].replace(/^\s*>\s?/, ''))
          i += 1
        }
        blocks.push(React.createElement('blockquote', { key: keyBase + '-b' + (key++) }, renderInline(buf.join('\n'), keyBase + '-b' + key)))
        continue
      }
      if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
        const items = []
        while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*([-*+]|\d+\.)\s+/, ''))
          i += 1
        }
        blocks.push(React.createElement('ul', { key: keyBase + '-b' + (key++) },
          items.map((item, idx) => React.createElement('li', { key: keyBase + '-l' + idx }, renderInline(item, keyBase + '-l' + idx)))))
        continue
      }
      if (/^\s*-{3,}\s*$/.test(line)) {
        blocks.push(React.createElement('hr', { key: keyBase + '-b' + (key++) }))
        i += 1
        continue
      }
      if (/^\s*$/.test(line)) {
        i += 1
        continue
      }
      const buf = [line]
      i += 1
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^```/.test(lines[i]) && !/^#{1,6}\s/.test(lines[i]) && !/^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
        buf.push(lines[i])
        i += 1
      }
      blocks.push(React.createElement('p', { key: keyBase + '-b' + (key++) }, renderInline(buf.join('\n'), keyBase + '-b' + key)))
    }
    return blocks
  }

  return { renderInline, renderMarkdown }
}

return {
  apply(ctx) {
    const store = createPanelStore()
    const markdown = createMarkdownRenderer(React)
    // 动态路径有 cordis timer 服务；npm 静态路径没有，回退到 setInterval 实现
    const timer = ctx.get('timer') || createTimerFallback()
    const slots = ctx.get('slots')
    // sessions 服务可能比本插件晚就绪：用到时再取，别在 apply 里一次定死
    const getSessions = () => ctx.get('sessions') || ctx.sessions
    if (!slots) return
    ctx.effect(() => styles.insert(PANEL_CSS), 'side-chat: panel styles')

    // 官方右侧栏（dsh-client-ui-sidebar-right）。把「侧边对话」注册成一个右栏 tab 类型，
    // 点击 ⤳ 或 /side 时在右栏打开；服务不可用时退回原来的浮层面板。
    const SIDEBAR_TAB_KIND = 'dsh-side-chat'
    let sidebarRightApi = null

    /** 订阅 store 的面板开关/最小化状态。 */
    function usePanelState() {
      const [isOpen, setLocal] = React.useState(store.getOpen())
      const [isMinimized, setMinLocal] = React.useState(store.getMinimized())
      React.useEffect(() => store.subscribe(() => {
        setLocal(store.getOpen())
        setMinLocal(store.getMinimized())
      }), [])
      return { isOpen, isMinimized }
    }

    /**
     * 当前「主视图」会话 id。
     * shell.overlay 的 standardProps 只提供 hooks（没有 sessionId 标准 prop），
     * 因此按 DSH 自身 ui-layout 的做法，从会话列表快照里取 retainedBy.mainView > 0 的那条。
     */
    function useCurrentSessionId(props) {
      return props.useSessions((state) => {
        const byId = (state && state.byId) || {}
        for (const id of Object.keys(byId)) {
          const retain = byId[id] && byId[id].retainedBy
          if (retain && (retain.mainView || 0) > 0) return id
        }
        return undefined
      })
    }

    /**
     * 打开侧边对话：优先在官方右侧栏开 tab（像子智能体对话那样占一列），
     * 右侧栏服务不可用或打开失败时，回退到原来的浮层面板。
     */
    function openSidechat(sessionId) {
      if (sidebarRightApi && sessionId) {
        try {
          sidebarRightApi.openTabIn(sessionId, SIDEBAR_TAB_KIND)
          return true
        } catch (err) {
          console.error('[side-chat] 右侧栏打开失败，回退浮层面板', err)
        }
      }
      return false
    }

    // ---- 会话标题栏右侧入口按钮 + openSignal 监听（/side 命令自动打开） ----
    /** 固定显示 chat 视图；必须是稳定引用（见 NativeChat 注释）。 */
    const FixedChatView = (vp) => vp.renderSlot('conversation.session', { view: 'chat' })

    /**
     * 原生对话视图：和 DSH 自带「子智能体对话」右栏 tab 同一套组件（SessionProvider + conversation.content），
     * 消息、输入框、停止、模型、问答卡片都由 DSH 自己渲染。失败时调 onFail，由外层退回自绘视图。
     */
    function NativeChat(p) {
      const { tabProps, mainSessionId, chatId, onFail } = p
      // onFail(msg, permanent)：permanent=true 表示这个页面里原生组件本身不可用（retain 抛错、没渲染出来）；
      // 否则只是这条对话这次打开失败（网络抖动、未知侧对话），只对它退回自绘视图。
      const [ready, setReady] = React.useState(false)
      const [reference, setReference] = React.useState(null)
      // 打开 = 取消归档（原生输入框直接发给会话，归档门会拦）+ 每 2s 续期；离开 = 通知宿主归档回去
      React.useEffect(() => {
        let alive = true
        const beat = async (first) => {
          try {
            const res = await host.call('sidechat/focus', { mainSessionId, id: chatId, native: true })
            if (!alive) return
            if (first) {
              if (res && res.ok) setReady(true)
              else onFail((res && res.error) || '无法打开这条侧对话', false)
            }
          } catch (err) {
            if (alive && first) onFail('无法打开这条侧对话：' + String(err), false)
          }
        }
        beat(true)
        const timer = setInterval(() => beat(false), 2000)
        // 窗口被遮挡/休眠后浏览器会给定时器降频；回到前台立刻补一次心跳，别让宿主以为我们已离开
        const onVisible = () => { if (!document.hidden) beat(false) }
        document.addEventListener('visibilitychange', onVisible)
        return () => {
          alive = false
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
          host.call('sidechat/focus', { mainSessionId, id: chatId, leave: true }).catch(() => {})
        }
      }, [mainSessionId, chatId])
      React.useEffect(() => {
        if (!ready) return undefined
        let held
        try {
          held = getSessions().retain(chatId, { source: 'sidebarChat', facets: { conversation: true } })
          // 会话打开失败（历史文件问题/迁移中）：原生视图会是一列空对话，没有任何提示 → 这条退回自绘视图
          if (held && held.ready && typeof held.ready.catch === 'function') {
            held.ready.catch((err) => { onFail('这条侧对话打不开：' + String((err && err.message) || err), false) })
          }
        } catch (err) {
          onFail('原生对话视图不可用：' + String(err), true)
          return undefined
        }
        setReference(held)
        return () => {
          setReference(null)
          try { held.release() } catch (err) { /* ignore */ }
        }
      }, [ready, chatId])
      // 内容只在会话引用变化时重建：每次渲染都新建 views 组件会让整个原生对话反复卸载重挂（闪烁）
      const renderFactorySlot = tabProps.renderFactorySlot
      const content = React.useMemo(() => {
        if (!reference) return null
        try {
          // 直接渲染 DSH 的 conversation.content（与子智能体右栏聊天同款）；固定显示 chat 视图
          return renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false }, {
            slots: { views: FixedChatView },
          })
        } catch (err) {
          return React.createElement('div', { className: 'dsh-sc-error' }, '原生对话视图出错：' + String((err && err.message) || err))
        }
      }, [reference, renderFactorySlot])
      // 渲染探针：DSH 工厂改名/下线时 renderFactorySlot 不会抛错，只会渲染成空白；
      // 挂载 3 秒后确认容器里真有原生对话内容（data-conversation-content），没有就退回自绘视图。
      const boxRef = React.useRef(null)
      React.useEffect(() => {
        if (!reference) return undefined
        const t = setTimeout(() => {
          const box = boxRef.current
          if (box && typeof box.querySelector === 'function' && !box.querySelector('[data-conversation-content]')) {
            onFail('原生对话组件没有渲染出来（DSH 版本可能不兼容）', true)
          }
        }, 3000)
        return () => clearTimeout(t)
      }, [reference])
      if (!reference) return React.createElement('div', { className: 'dsh-sc-native-loading' }, '正在打开…')
      return React.createElement('div', { className: 'dsh-sc-native', ref: boxRef },
        React.createElement(tabProps.SessionProvider, { session: reference }, content),
        p.draft ? React.createElement('div', { className: 'dsh-sc-draft-empty' },
          React.createElement(SideChatGlyph, { size: 28 }),
          React.createElement('strong', null, '侧边对话'),
          React.createElement('span', null, '在这里继续提问，不会打断主对话。')) : null)
    }

    function SideToggle(props) {
      const { isOpen, isMinimized } = usePanelState()
      const sessionId = props.sessionId || useCurrentSessionId(props)
      // 主对话里也能看到「有侧对话在跑」：轮询 state 时顺便统计运行中的条数
      const [activeCount, setActiveCount] = React.useState(0)
      React.useEffect(() => {
        if (!timer) return undefined
        return timer.interval(async () => {
          if (!sessionId) return
          try {
            const res = await host.call('sidechat/state', { mainSessionId: sessionId, exclude: readArchivedIds(), autoHide: readAutoHide() })
            if (res && Array.isArray(res.chats)) setActiveCount(res.chats.filter((c) => c && c.status === 'running').length)
            if (res && typeof res.openSignal === 'number') {
              const prev = lastOpenSignals.get(sessionId)
              if (prev === undefined) {
                // 首次挂载：记录基线，不自动打开（换会话/刷新页面不弹面板）
                lastOpenSignals.set(sessionId, res.openSignal)
                return
              }
              if (res.openSignal > prev) {
                lastOpenSignals.set(sessionId, res.openSignal)
                if (!openSidechat(sessionId)) store.setOpen(true)
              }
            }
          } catch (err) {
            console.error('[side-chat] openSignal 监听失败', err)
          }
        }, 2000)
      }, [timer, sessionId])
      return React.createElement('button', {
        id: 'dsh-sidechat-toggle',
        type: 'button',
        'aria-label': isMinimized ? '恢复侧边对话' : '侧边对话（并行 agent 会话，独立上下文）',
        title: isMinimized ? '恢复侧边对话' : '侧边对话（并行 agent 会话，独立上下文）',
        onClick: () => {
          if (openSidechat(sessionId)) return
          if (store.getOpen() && !store.getMinimized()) store.setOpen(false)
          else store.setOpen(true)
        },
      },
        React.createElement(SideChatGlyph, { size: 16 }),
        activeCount > 0
          ? React.createElement('span', {
              className: 'dsh-sc-toggle-badge',
              title: activeCount + ' 条侧对话正在运行',
            }, String(activeCount))
          : null,
      )
    }

    // ---- 侧边面板（inline=true 时作为官方右侧栏 tab 正文渲染，否则是浮层面板） ----
    function SidePanel(props) {
      const inline = props.inline === true
      const { isOpen, isMinimized } = usePanelState()
      const [chats, setChats] = React.useState([])
      const [selectedId, setSelectedId] = React.useState(null)
      const [messages, setMessages] = React.useState([])
      const [input, setInput] = React.useState('')
      const [draftSession, setDraftSession] = React.useState(null)
      const [draftAttempt, setDraftAttempt] = React.useState(0)
      const [creating, setCreating] = React.useState(false)
      const createGuard = React.useRef(false)
      // 发送中标志：防回车连击/回车+按钮重复发同一段
      const [sending, setSending] = React.useState(false)
      const [notice, setNotice] = React.useState('')
      const [bringingBack, setBringingBack] = React.useState(false)
      // 模型：可选目录按 provider 分组；nextSelection 只影响下一条新建的侧对话
      const [models, setModels] = React.useState([])
      const [nextSelection, setNextSelection] = React.useState('')
      // 新建侧对话的上下文来源：none（独立）| recent（最近若干轮）| full（全部对话文字）
      const [nextInherit, setNextInherit] = React.useState('none')
      // 新建时选定的推理强度（空 = 跟随模型默认）
      const [nextEffort, setNextEffort] = React.useState('')
      // 选中侧对话的花费（来自计费插件，取不到时为 null）
      const [usage, setUsage] = React.useState(null)
      // 当前模型信息（reasoning 档位等，按需从宿主精确查询）
      const [modelInfo, setModelInfo] = React.useState(null)
      // 运行中回合的逐步骤进度（伪流式：思考/工具/结果，宿主按会话事件抽取）
      const [trace, setTrace] = React.useState([])
      const [running, setRunning] = React.useState(false)
      // 侧对话正在等待用户回答的问题（ask_user_question 已调用、未答复）
      const [question, setQuestion] = React.useState(null)
      // 问答通道的待答问题（callId + 问题定义）与当前作答草稿
      const [questions, setQuestions] = React.useState([])
      const [answerDraft, setAnswerDraft] = React.useState({})
      // 右栏从草稿开始；不支持右栏的旧环境保留原列表入口。
      const [view, setView] = React.useState(inline ? 'draft' : 'list')
      const [autoHide, setAutoHide] = React.useState(readAutoHide)
      const [modelParams, setModelParams] = React.useState(readModelParams)
      const [nativeFailed, setNativeFailed] = React.useState(nativeBroken)
      const [failedChats, setFailedChats] = React.useState({})
      // 刚新建、state 还没轮询到的对话 id（避免被「选中项不存在」的保护逻辑弹回列表）
      const [pendingChatId, setPendingChatId] = React.useState(null)
      // 改名：列表项上点 ✎ 进入内联编辑，回车/失焦提交，Esc 取消
      const [renamingId, setRenamingId] = React.useState(null)
      const [renameText, setRenameText] = React.useState('')
      // 折叠：逐条消息手动折叠（超长消息默认折叠）+ 步骤区折叠
      const [collapsedMsgs, setCollapsedMsgs] = React.useState({})
      const [traceCollapsed, setTraceCollapsed] = React.useState(false)
      const msgBoxRef = React.useRef(null)
      // 改名去重：回车提交后输入框卸载会再触发一次 blur，避免重复 RPC
      const renameGuardRef = React.useRef(null)
      const [width, setWidth] = React.useState(380)
      const [dragging, setDragging] = React.useState(false)
      const dragRef = React.useRef(null)
      // 右栏 tab 是 session 作用域席位，直接带 sessionId；浮层只能从会话列表快照里推。
      const sessionId = props.sessionId || useCurrentSessionId(props)

      // 模型选择项 <-> 下拉框值（'provider::model'）
      const keyOfSelection = (sel) => (sel && sel.provider && sel.model ? sel.provider + '::' + sel.model : '')
      const parseSelection = (key) => {
        if (!key) return undefined
        const at = key.indexOf('::')
        if (at <= 0) return undefined
        return { provider: key.slice(0, at), model: key.slice(at + 2) }
      }

      const refreshState = React.useCallback(async () => {
        if (!sessionId) return
        try {
          const res = await host.call('sidechat/state', { mainSessionId: sessionId, exclude: readArchivedIds(), autoHide })
          if (!res || !Array.isArray(res.chats)) return
          // 内容级比较：无变化时不触发重渲染
          setChats((prev) => {
            if (prev.length === res.chats.length && prev.every((c, i) =>
              c.id === res.chats[i].id &&
              c.status === res.chats[i].status &&
              c.error === res.chats[i].error &&
              c.lastPreview === res.chats[i].lastPreview &&
              c.updatedAt === res.chats[i].updatedAt &&
              JSON.stringify(c.title) === JSON.stringify(res.chats[i].title))) {
              return prev
            }
            return res.chats
          })
        } catch (err) {
          console.error('[side-chat] state 失败', err)
        }
      }, [sessionId, autoHide])

      const nativeActiveRef = React.useRef(false)
      const refreshEvents = React.useCallback(async () => {
        if (!sessionId || !selectedId) return
        // 原生视图自己订阅会话，不需要再轮询 events（轮询会让面板每秒重渲染）
        if (nativeActiveRef.current) return
        try {
          const res = await host.call('sidechat/events', { mainSessionId: sessionId, id: selectedId })
          if (res && res.ok && Array.isArray(res.messages)) setMessages(res.messages)
          if (res && res.ok) {
            setTrace(Array.isArray(res.trace) ? res.trace : [])
            setRunning(res.running === true)
            setQuestion(res.question || null)
            setQuestions(Array.isArray(res.questions) ? res.questions : [])
          }
        } catch (err) {
          console.error('[side-chat] events 失败', err)
        }
      }, [sessionId, selectedId])

      // 模型目录只在挂载时取一次；取不到就不显示选择器（不影响已有功能）
      React.useEffect(() => {
        let alive = true
        host.call('sidechat/models')
          .then((res) => {
            if (alive && res && Array.isArray(res.providers)) setModels(res.providers)
          })
          .catch((err) => console.error('[side-chat] 模型目录获取失败', err))
        return () => { alive = false }
      }, [])

      React.useEffect(() => {
        if (!inline && !isOpen) return undefined
        refreshState()
        refreshEvents()
        if (!timer) return undefined
        return timer.interval(() => {
          refreshState()
          refreshEvents()
        }, 1000)
      }, [isOpen, timer, refreshState, refreshEvents])

      React.useEffect(() => {
        if (chats.length === 0) setMessages([])
      }, [chats])

      // 自动滚动：仅在消息真实变化/切换对话/重新打开/恢复时，且用户接近底部时跟随（B2 修复）
      const scrollAnchorRef = React.useRef(null)
      const prevMinRef = React.useRef(false)
      const prevOpenRef = React.useRef(false)
      React.useEffect(() => {
        const prev = scrollAnchorRef.current
        const selChanged = !prev || prev.sel !== selectedId
        const opened = isOpen && !prevOpenRef.current
        const restored = prevMinRef.current && !isMinimized
        prevOpenRef.current = isOpen
        prevMinRef.current = isMinimized
        scrollAnchorRef.current = { sig: null, sel: selectedId }
        const box = msgBoxRef.current
        if (!box) return
        const last = messages.length ? messages[messages.length - 1] : null
        const sig = messages.length + ':' + (last ? last.time : '') + ':' + (last ? last.text.length : 0)
        const contentChanged = prev ? prev.sig !== sig : true
        scrollAnchorRef.current = { sig, sel: selectedId }
        if (!selChanged && !contentChanged && !opened && !restored) return
        const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120
        if (selChanged || opened || restored || nearBottom) {
          box.scrollTop = box.scrollHeight
        }
      }, [messages, selectedId, isOpen, isMinimized])

      // 切到别的侧对话时清掉折叠状态（否则 A 里折叠的第 3 条会在 B 里也折叠）
      React.useEffect(() => {
        setCollapsedMsgs({})
        setTraceCollapsed(false)
      }, [selectedId])

      // 对话页但选中项已消失（被归档/关闭）时退回列表；刚新建、状态还没刷新到的 id 先放行
      React.useEffect(() => {
        if (view !== 'chat') return
        if (!selectedId) {
          setView('list')
          return
        }
        if (chats.some((c) => c.id === selectedId)) {
          if (pendingChatId === selectedId) setPendingChatId(null)
          return
        }
        if (pendingChatId !== selectedId) {
          setSelectedId(null)
          setView('list')
        }
      }, [view, selectedId, chats, pendingChatId])

      React.useEffect(() => {
        if (inline && view === 'draft' && !draftSession && sessionId) createChat()
      }, [inline, view, sessionId, draftAttempt])

      React.useEffect(() => {
        if (!draftSession || !chats.some((c) => c.id === draftSession.id)) return
        setDraftSession(null)
        if (view === 'draft') {
          setSelectedId(draftSession.id)
          setView('chat')
        }
      }, [chats, draftSession, view])

      // 模型精确信息：只在生效模型变化时查一次
      const infoChat = view === 'chat' ? chats.find((c) => c.id === selectedId) : undefined
      const routeSelectionForInfo = infoChat ? infoChat.selection : parseSelection(nextSelection)
      const infoProvider = routeSelectionForInfo && routeSelectionForInfo.provider
      const infoModel = routeSelectionForInfo && routeSelectionForInfo.model
      React.useEffect(() => {
        if (!infoProvider || !infoModel) {
          setModelInfo(null)
          return undefined
        }
        let alive = true
        host.call('sidechat/model-info', { provider: infoProvider, model: infoModel })
          .then((res) => { if (alive) setModelInfo(res && res.ok ? res.info : null) })
          .catch(() => { if (alive) setModelInfo(null) })
        return () => { alive = false }
      }, [infoProvider, infoModel])

      // 花费：选中对话或消息更新时问一次计费插件（拿不到就隐藏）
      const lastMessageTime = messages.length ? messages[messages.length - 1].time : 0
      React.useEffect(() => {
        if (!sessionId || !selectedId) {
          setUsage(null)
          return undefined
        }
        let alive = true
        host.call('sidechat/usage', { mainSessionId: sessionId, id: selectedId })
          .then((res) => { if (alive) setUsage(res && res.ok ? res.usage : null) })
          .catch(() => { if (alive) setUsage(null) })
        return () => { alive = false }
      }, [sessionId, selectedId, lastMessageTime])

      // 显示这条对话的是自绘视图/浮层（原生组件不可用或这条失败过）→ 告诉宿主问答由本插件接管（只改标记，不动归档）
      const canNativeHere = inline && !nativeFailed && !failedChats[selectedId]
        && Boolean(getSessions()) && Boolean(props.SessionProvider) && typeof props.renderFactorySlot === 'function'
      React.useEffect(() => {
        if (view !== 'chat' || !selectedId || !sessionId || canNativeHere) return
        host.call('sidechat/focus', { mainSessionId: sessionId, id: selectedId, native: false, flagOnly: true }).catch(() => {})
      }, [view, selectedId, sessionId, canNativeHere])

      // Markdown 渲染（仅在消息变化时解析；B5 修复：key 用消息索引）
      const renderedMessages = React.useMemo(
        () => messages.map((m, index) => ({
          role: m.role,
          time: m.time,
          text: m.text || '',
          thinking: m.thinking || '',
          blocks: markdown.renderMarkdown(m.text, 'm' + index + '_'),
        })),
        [messages],
      )

      if (!inline && !isOpen) return null

      // 最小化态（仅浮层）：右侧底部小胶囊（对话继续后台运行，点击恢复）
      if (!inline && isMinimized) {
        const runningCount = chats.filter((c) => c.status === 'running').length
        return React.createElement('div', {
          className: 'dsh-sc-pill',
          role: 'button',
          title: '恢复侧边对话',
          onClick: () => store.setMinimized(false),
          'data-window-drag-exclude': '',
        },
          React.createElement('span', { className: 'dsh-sc-dot' + (runningCount ? ' running' : '') }),
          React.createElement('span', null, '⤳ 侧边对话'),
          runningCount ? React.createElement('span', { className: 'dsh-sc-pill-count' }, runningCount + ' 运行中') : null,
        )
      }

      const selected = view === 'chat' ? chats.find((c) => c.id === selectedId) || null : null

      // 当前生效模型（选中对话 / 新建默认）。effort 档位要按模型精确查询，目录里只有名字。
      const routeKey = selected ? keyOfSelection(selected.selection) : nextSelection
      const efforts = modelInfo && modelInfo.reasoning && Array.isArray(modelInfo.reasoning.efforts)
        ? modelInfo.reasoning.efforts
        : []
      const defaultEffort = modelInfo && modelInfo.reasoning ? modelInfo.reasoning.defaultEffort : undefined
      const effortValue = selected
        ? (selected.selection && selected.selection.reasoningEffort) || defaultEffort || ''
        : nextEffort || (modelParams[routeKey] && modelParams[routeKey].effort) || defaultEffort || ''

      const startRename = (c) => {
        setRenamingId(c.id)
        setRenameText(typeof c.title === 'string'
          ? c.title
          : c.title && typeof c.title.title === 'string' ? c.title.title : '')
      }
      // 宿主是启动时加载的：客户端热更新后若宿主还没有 rename 路由，会拿到 404/405
      const renameErrorText = (raw) => {
        const text = String(raw || '改名失败')
        return /40[45]/.test(text) ? '改名失败：宿主还没加载改名功能，请完全退出并重开 App' : text.startsWith('改名失败') ? text : '改名失败：' + text
      }
      const commitRename = async (id) => {
        if (renameGuardRef.current === id) return
        renameGuardRef.current = id
        setTimeout(() => {
          if (renameGuardRef.current === id) renameGuardRef.current = null
        }, 800)
        const title = String(renameText || '').trim()
        setRenamingId(null)
        if (!title) return
        try {
          const res = await host.call('sidechat/rename', { mainSessionId: sessionId, id, title })
          if (res && !res.ok) setNotice(renameErrorText(res.error || '改名失败'))
          else setChats((prev) => prev.map((c) => (c.id === id ? Object.assign({}, c, { title: (res && res.title) || title }) : c)))
          refreshState()
        } catch (err) {
          setNotice(renameErrorText(String(err && err.message ? err.message : err)))
        }
      }

      const createChat = async () => {
        if (!sessionId || createGuard.current) return
        createGuard.current = true
        setCreating(true)
        setNotice('')
        try {
          const chosen = parseSelection(nextSelection)
          if (chosen && nextEffort) chosen.reasoningEffort = nextEffort
          const opened = await host.call('sidechat/open', {
            mainSessionId: sessionId,
            draft: inline,
            selection: chosen,
            inherit: nextInherit === 'none' ? undefined : nextInherit,
            autoHide,
            modelParams,
          })
          if (!opened?.ok || !opened.id) {
            setNotice('创建失败：' + (opened?.error || '无法取得侧对话'))
            return
          }
          if (inline) {
            setDraftSession(opened)
          } else {
            setInput('')
            setPendingChatId(opened.id)
            setSelectedId(opened.id)
            setView('chat')
          }
          if (opened.notice) setNotice(opened.notice)
          refreshState()
        } catch (err) {
          setNotice('创建失败：' + String(err))
        } finally {
          createGuard.current = false
          setCreating(false)
        }
      }

      // 切换选中侧对话的模型路由（provider/model/effort 一起写，下一轮生效）
      const applyRoute = async (selection, what) => {
        setNotice('正在切换' + what + '…')
        try {
          const res = await host.call('sidechat/select-model', { mainSessionId: sessionId, id: selected.id, selection })
          if (res && res.ok) setNotice('已切换' + what + '，下一轮生效')
          else setNotice((res && res.error) || ('切换' + what + '失败'))
          refreshState()
        } catch (err) {
          setNotice('切换' + what + '失败：' + String(err))
        }
      }
      // 换模型：有选中的侧对话就切它，没有就只记下一条新建用的模型
      const pickModel = async (key) => {
        const saved = modelParams[key]
        if (!selected) {
          setNextSelection(key)
          // 换了模型，之前手选的推理强度不再适用：有这个模型的已存参数就用它，否则回到默认
          setNextEffort('')
          return
        }
        const selection = parseSelection(key)
        if (!selection) return
        const nextEff = (saved && saved.effort) || effortValue
        if (nextEff) selection.reasoningEffort = nextEff
        await applyRoute(selection, '模型')
      }
      // 换推理强度：同样作用于选中对话；没有选中时记给下一条新建
      const pickEffort = async (effort) => {
        if (!selected) {
          setNextEffort(effort)
          return
        }
        const selection = parseSelection(keyOfSelection(selected.selection))
        if (!selection) return
        if (effort) selection.reasoningEffort = effort
        await applyRoute(selection, '推理强度')
      }

      const send = async () => {
        const text = input.trim()
        if (!text || !selectedId || sending) return
        setSending(true)
        setNotice('')
        try {
          const res = await host.call('sidechat/send', { mainSessionId: sessionId, id: selectedId, text })
          if (res && !res.ok) setNotice(res.error || '发送失败')
          else setInput('')
          refreshEvents()
        } catch (err) {
          setNotice('发送失败：' + String(err))
        } finally {
          setSending(false)
        }
      }

      const bringBack = async () => {
        if (!selectedId || bringingBack) return
        setBringingBack(true)
        setNotice('正在总结并带回主对话…')
        try {
          const res = await host.call('sidechat/bring-back', { mainSessionId: sessionId, id: selectedId })
          if (res && res.ok) {
            setNotice('已把摘要注入主对话')
          } else if (res && res.error === 'main-busy') {
            setNotice('主对话正忙，请稍后再试')
          } else {
            setNotice((res && res.error) || '带回失败')
          }
          refreshEvents()
        } catch (err) {
          setNotice('带回失败：' + String(err))
        } finally {
          setBringingBack(false)
        }
      }

      const stopChat = async () => {
        if (!selectedId) return
        setNotice('正在停止…')
        try {
          const res = await host.call('sidechat/stop', { mainSessionId: sessionId, id: selectedId })
          setNotice(res && res.ok ? '已停止' : (res && res.error) || '停止失败')
          refreshState()
          refreshEvents()
        } catch (err) {
          setNotice('停止失败：' + String(err))
        }
      }

      const closeChat = async (id) => {
        try {
          const res = await host.call('sidechat/close', { mainSessionId: sessionId, id })
          if (res && !res.ok) setNotice(res.error || '归档失败')
          else {
            rememberArchivedId(id)
            if (id === selectedId) {
              setSelectedId(null)
              setView('list')
            }
          }
          refreshState()
        } catch (err) {
          setNotice('归档失败：' + String(err))
        }
      }

      const timeOf = (ts) => {
        try {
          return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        } catch (err) {
          return ''
        }
      }

      // ---- 面板拖拽调宽（setPointerCapture，无需 document 级监听） ----
      const onResizeDown = (e) => {
        e.preventDefault()
        dragRef.current = { startX: e.clientX, startWidth: width }
        try {
          e.target.setPointerCapture(e.pointerId)
        } catch (err) {
          console.error('[side-chat] 指针捕获失败', err)
        }
        setDragging(true)
      }
      const onResizeMove = (e) => {
        const drag = dragRef.current
        if (!drag) return
        const next = drag.startWidth + drag.startX - e.clientX
        setWidth(Math.min(900, Math.max(300, next)))
      }
      const onResizeUp = () => {
        dragRef.current = null
        setDragging(false)
      }
      const resizer = React.createElement('div', {
        className: 'dsh-sc-resizer' + (dragging ? ' dragging' : ''),
        title: '拖动调整宽度，双击复位',
        onPointerDown: onResizeDown,
        onPointerMove: onResizeMove,
        onPointerUp: onResizeUp,
        onPointerCancel: onResizeUp,
        onDoubleClick: () => setWidth(380),
      })

      const isErrorText = (text) => /失败|错误|上限|正忙|不能为空|未知|缺失|不在线/.test(text)

      // ---- 模型选择器（目录拿不到时不渲染，一切照旧） ----
      const knownModelKeys = new Set()
      for (const group of models) {
        for (const model of group.models) knownModelKeys.add(group.provider + '::' + model.id)
      }
      // 列表页只修改下一条侧对话；对话页只修改当前会话。
      const inheritLabels = { none: '独立上下文', recent: '继承最近', full: '继承完整' }
      const inheritPicker = React.createElement('select', {
        className: 'dsh-sc-select',
        'aria-label': '新建侧对话时使用的上下文',
        title: '下一条新建侧对话的上下文：独立 / 继承最近（最近约 20 条对话）/ 继承完整（主对话全部对话文字）——两种继承都不带工具调用，也不影响已建对话',
        value: nextInherit,
        onChange: (e) => setNextInherit(e.target.value),
      },
        React.createElement('option', { value: 'none' }, inheritLabels.none),
        React.createElement('option', { value: 'recent' }, inheritLabels.recent),
        React.createElement('option', { value: 'full' }, inheritLabels.full),
      )
      const pickerValue = selected ? keyOfSelection(selected.selection) : nextSelection
      const picker = models.length === 0 ? null : React.createElement('select', {
        className: 'dsh-sc-select',
        'aria-label': '模型',
        title: selected ? '该侧对话使用的模型（切换后下一轮生效）' : '新建侧对话使用的模型（默认跟随主对话）',
        value: pickerValue,
        onChange: (e) => pickModel(e.target.value),
      },
        selected ? null : React.createElement('option', { value: '' }, '跟随主对话'),
        pickerValue && !knownModelKeys.has(pickerValue)
          ? React.createElement('option', { value: pickerValue },
              ((selected && selected.selection && selected.selection.model) || '当前模型') + '（当前）')
          : null,
        models.map((group) => React.createElement('optgroup', { key: 'provider:' + group.provider, label: group.name },
          group.models.map((model) => React.createElement('option', { key: group.provider + '::' + model.id, value: group.provider + '::' + model.id }, model.name)))),
      )

      // 推理强度：只在该模型声明了 effort 档位时出现
      const effortPicker = efforts.length === 0 ? null : React.createElement('select', {
        className: 'dsh-sc-select dsh-sc-select-effort',
        'aria-label': '推理强度',
        title: selected ? '该侧对话的推理强度（切换后下一轮生效）' : '新建侧对话的推理强度',
        value: effortValue,
        onChange: (e) => pickEffort(e.target.value),
      }, efforts.map((effort) => React.createElement('option', { key: effort.id, value: effort.id }, effort.name || effort.id)))

      const chatTitle = selected
        ? (typeof selected.title === 'string'
            ? selected.title
            : selected.title && typeof selected.title.title === 'string' ? selected.title.title : '侧对话')
        : '侧边对话'
      // 右栏里且原生组件可用 → 对话页用 DSH 原生对话视图；否则沿用自绘视图
      const nativeMissing = !inline ? '' : !getSessions() ? 'sessions 服务'
        : !props.SessionProvider ? 'SessionProvider' : typeof props.renderFactorySlot !== 'function' ? 'renderFactorySlot' : ''
      const nativeOk = inline && !nativeFailed && !nativeMissing
      const nativeId = view === 'draft' ? draftSession?.id : view === 'chat' ? selectedId : null
      const useNative = nativeOk && Boolean(nativeId) && !failedChats[nativeId]
      nativeActiveRef.current = useNative
      const head = React.createElement('div', { className: 'dsh-sc-head' },
        view !== 'list'
          ? React.createElement('button', {
              className: 'dsh-sc-btn dsh-sc-back',
              onClick: () => setView('list'),
              title: '返回对话列表',
              'aria-label': '返回对话列表',
            }, sideIcon('back'))
          : null,
        React.createElement('div', { className: 'dsh-sc-head-title' },
          view === 'chat'
            ? React.createElement('span', { className: 'dsh-sc-head-chat', title: chatTitle }, chatTitle)
            : view === 'settings'
              ? React.createElement('span', { className: 'dsh-sc-head-chat' }, '设置')
              : React.createElement('span', { className: 'dsh-sc-section-label' }, inline ? '对话' : '侧边对话'),
        ),
        view === 'chat' && useNative
          ? React.createElement(React.Fragment, null,
              React.createElement('button', {
                className: 'dsh-sc-btn wide',
                onClick: bringBack,
                disabled: bringingBack,
                title: '让侧对话总结自己的内容，以折叠提示行注入主对话',
              }, bringingBack ? '总结中…' : '带回主对话'),
              React.createElement('button', {
                className: 'dsh-sc-btn wide',
                onClick: () => closeChat(selectedId),
                title: '归档该侧对话（按 DSH 归档逻辑：停止运行并进归档列表，可在归档里找回）',
              }, '归档'))
          : null,
        view === 'chat' && !useNative ? picker : null,
        view === 'chat' && !useNative ? effortPicker : null,
        view === 'list'
          ? React.createElement('button', {
              className: 'dsh-sc-btn dsh-sc-new', disabled: creating,
              onClick: () => {
                if (!inline) { createChat(); return }
                setNotice('')
                setView('draft')
              },
            }, sideIcon('add'), '新建')
          : null,
        view === 'list'
          ? React.createElement('button', {
              className: 'dsh-sc-btn',
              onClick: () => setView('settings'),
              title: '侧边对话设置',
              'aria-label': '侧边对话设置',
            }, sideIcon('settings'))
          : null,
        inline ? null : React.createElement('button', {
          className: 'dsh-sc-btn',
          onClick: () => store.setMinimized(true),
          title: '缩小到右侧（对话继续运行）',
        }, '—'),
        inline ? null : React.createElement('button', { className: 'dsh-sc-btn', onClick: () => store.setOpen(false), title: '关闭面板' }, '✕'),
      )

      const list = chats.length === 0
        ? React.createElement('div', { className: 'dsh-sc-list-empty' },
            React.createElement('strong', null, '还没有侧边对话'),
            React.createElement('span', null, '点击「新建」开始一条不打扰主对话的并行会话。'))
        : React.createElement('div', { className: 'dsh-sc-list' }, chats.map((c) => {
            const title = typeof c.title === 'string' ? c.title : c.title && typeof c.title.title === 'string' ? c.title.title : '侧对话'
            const status = c.status === 'running' ? '运行中' : c.error ? '出错' : ''
            return React.createElement('div', { key: c.id, className: 'dsh-sc-item' },
              renamingId === c.id
                ? React.createElement('input', {
                    className: 'dsh-sc-rename-input',
                    'aria-label': '侧对话名称',
                    value: renameText,
                    autoFocus: true,
                    onChange: (e) => setRenameText(e.target.value),
                    onKeyDown: (e) => {
                      if (e.nativeEvent.isComposing) return
                      if (e.key === 'Enter') commitRename(c.id)
                      else if (e.key === 'Escape') setRenamingId(null)
                    },
                    onBlur: () => commitRename(c.id),
                  })
                : React.createElement(React.Fragment, null,
                    React.createElement('button', {
                      className: 'dsh-sc-item-open',
                      type: 'button',
                      title: title + (c.inheritMode === 'full' ? ' · 继承完整' : c.inheritMode === 'recent' ? ' · 继承最近' : ''),
                      onClick: () => { setSelectedId(c.id); setView('chat') },
                    },
                      React.createElement(SideChatGlyph, { size: 16 }),
                      React.createElement('span', { className: 'dsh-sc-item-title' },
                        React.createElement('span', { className: 'dsh-sc-item-name' }, title),
                        React.createElement('span', { className: 'dsh-sc-item-preview' }, c.lastPreview || '还没有消息')),
                      status ? React.createElement('span', { className: 'dsh-sc-chip' + (status === '出错' ? ' error' : '') },
                        React.createElement('span', { className: 'dsh-sc-dot ' + (status === '出错' ? 'error' : 'running') }), status) : null),
                    React.createElement('button', {
                      className: 'dsh-sc-rename',
                      type: 'button',
                      'aria-label': '重命名：' + title,
                      title: '重命名这条侧对话',
                      onClick: () => startRename(c),
                    }, sideIcon('edit'))))
          }))

      const traceBox = running || trace.length
        ? React.createElement('div', { className: 'dsh-sc-trace' },
            React.createElement('div', {
              className: 'dsh-sc-trace-head dsh-sc-clickable',
              title: traceCollapsed ? '展开步骤' : '折叠步骤',
              onClick: () => setTraceCollapsed((value) => !value),
            },
              running ? React.createElement('span', { className: 'dsh-sc-trace-dot running' }) : null,
              running ? '运行中…' : '本轮步骤',
              React.createElement('span', { className: 'dsh-sc-trace-count' }, traceCollapsed ? '▸' : '▾'),
            ),
            traceCollapsed ? null : trace.slice(-8).map((row, index) => React.createElement('div', {
              key: index,
              className: 'dsh-sc-trace-row ' + (row && row.kind ? row.kind : 'text'),
            },
              React.createElement('span', { className: 'dsh-sc-trace-kind' },
                row && row.kind === 'thinking' ? '思考' : row && row.kind === 'tool' ? '工具' : '结果'),
              React.createElement('span', { className: 'dsh-sc-trace-text' }, String((row && row.text) || '')),
            )),
          )
        : null

      const setDraft = (callId, questionId, patch) => setAnswerDraft((prev) => {
        const call = prev[callId] || { selected: {}, custom: {} }
        return Object.assign({}, prev, {
          [callId]: {
            selected: Object.assign({}, call.selected, patch.selected === undefined ? {} : { [questionId]: patch.selected }),
            custom: Object.assign({}, call.custom, patch.custom === undefined ? {} : { [questionId]: patch.custom }),
          },
        })
      })
      const submitAnswer = async (item) => {
        if (!selectedId) return
        const draft = answerDraft[item.callId] || { selected: {}, custom: {} }
        const answers = item.questions.map((one) => {
          const selected = (draft.selected && draft.selected[one.id]) || []
          const custom = (draft.custom && draft.custom[one.id]) || ''
          return { id: one.id, selected, ...custom ? { custom } : {} }
        })
        try {
          const res = await host.call('sidechat/answer', { mainSessionId: sessionId, id: selectedId, callId: item.callId, answers })
          setNotice(res && res.ok ? '已提交回答' : (res && res.error) || '回答失败')
          if (res && res.ok) refreshEvents()
        } catch (err) {
          setNotice('回答失败：' + String(err))
        }
      }

      const questionsBox = selected && questions.length
        ? questions.map((item) => React.createElement('div', { className: 'dsh-sc-question', key: item.callId },
            React.createElement('div', { className: 'dsh-sc-question-title' }, '侧对话在等你回答'),
            item.questions.map((one) => {
              const draft = answerDraft[item.callId] || {}
              const selectedLabels = (draft.selected && draft.selected[one.id]) || []
              const customText = (draft.custom && draft.custom[one.id]) || ''
              return React.createElement('div', { className: 'dsh-sc-q-item', key: one.id },
                React.createElement('div', { className: 'dsh-sc-question-text' }, one.text),
                one.detail ? React.createElement('div', { className: 'dsh-sc-q-detail' }, one.detail) : null,
                one.options && one.options.length
                  ? React.createElement('div', { className: 'dsh-sc-question-options' },
                      one.options.map((option) => {
                        const active = selectedLabels.indexOf(option.label) >= 0
                        return React.createElement('button', {
                          key: option.label,
                          type: 'button',
                          className: 'dsh-sc-q-option' + (active ? ' active' : ''),
                          title: option.description || '',
                          onClick: () => {
                            const next = one.multiSelect
                              ? active ? selectedLabels.filter((label) => label !== option.label) : selectedLabels.concat(option.label)
                              : [option.label]
                            setDraft(item.callId, one.id, { selected: next })
                          },
                        }, option.label)
                      }))
                  : null,
                React.createElement('input', {
                  className: 'dsh-sc-q-custom',
                  placeholder: one.options && one.options.length ? '或输入自定义回答…' : '输入你的回答…',
                  value: customText,
                  onChange: (e) => setDraft(item.callId, one.id, { custom: e.target.value }),
                  onKeyDown: (e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitAnswer(item)
                  },
                }),
              )
            }),
            React.createElement('div', { className: 'dsh-sc-question-actions' },
              React.createElement('button', { className: 'dsh-sc-btn primary', onClick: () => submitAnswer(item) }, '提交回答'),
            ),
          ))
        : null

      const questionBox = !questions.length && question && selected
        ? React.createElement('div', { className: 'dsh-sc-question' },
            React.createElement('div', { className: 'dsh-sc-question-title' }, '侧对话在等你回答'),
            React.createElement('div', { className: 'dsh-sc-question-text' }, String(question.text || '')),
            question.options && question.options.length
              ? React.createElement('div', { className: 'dsh-sc-question-options' },
                  question.options.map((label, index) => React.createElement('span', {
                    key: index,
                    className: 'dsh-sc-question-option',
                  }, String(label))))
              : null,
            React.createElement('div', { className: 'dsh-sc-question-hint' },
              '面板暂不支持直接作答：可以点「停止」中断这一轮，或等它自己超时'),
          )
        : null

      const body = selected
        ? React.createElement('div', { ref: msgBoxRef, className: 'dsh-sc-msg' },
            questionsBox,
            questionBox,
            traceBox,
            renderedMessages.length === 0
              ? React.createElement('div', { className: 'dsh-sc-empty' }, '还没有消息\n发一句话开始这段并行对话')
              : renderedMessages.map((m, index) => {
                  const autoFold = typeof m.text === 'string' && m.text.length > 600
                  const folded = index in collapsedMsgs ? collapsedMsgs[index] : autoFold
                  return React.createElement('div', {
                    key: index,
                    className: 'dsh-sc-row ' + m.role + (folded ? ' folded' : ''),
                  },
                    React.createElement('div', { className: 'dsh-sc-meta' },
                      React.createElement('span', null, m.role === 'user' ? '你' : '侧对话助手'),
                      React.createElement('span', null, timeOf(m.time)),
                      React.createElement('button', {
                        className: 'dsh-sc-fold',
                        title: folded ? '展开这条消息' : '折叠这条消息',
                        onClick: () => setCollapsedMsgs((prev) => Object.assign({}, prev, { [index]: !folded })),
                      }, folded ? '展开' : '折叠'),
                    ),
                    folded
                      ? React.createElement('div', { className: 'dsh-sc-bubble dsh-sc-folded' },
                          String(m.text || '').slice(0, 240) + ((m.text || '').length > 240 ? '…' : ''))
                      : React.createElement('div', { className: 'dsh-sc-bubble' },
                          m.thinking
                            ? React.createElement('details', { className: 'dsh-sc-think' },
                                React.createElement('summary', null, '思考过程'),
                                React.createElement('div', { className: 'dsh-sc-think-body' }, m.thinking),
                              )
                            : null,
                          m.blocks,
                        ),
                  )
                }),
          )
        : React.createElement('div', { className: 'dsh-sc-msg' },
            React.createElement('div', { className: 'dsh-sc-empty' }, '从上方列表选择一条侧对话\n或点击「＋ 新建」开一条新的'))

      const formatTokens = (n) => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n))
      const usageLine = usage && (usage.costCny !== undefined || usage.input !== undefined)
        ? React.createElement('div', { className: 'dsh-sc-usage' },
            usage.costCny !== undefined
              ? React.createElement('span', null, '费用 ¥' + Number(usage.costCny).toFixed(4))
              : null,
            usage.cacheRead !== undefined ? React.createElement('span', null, '缓存 ' + formatTokens(usage.cacheRead)) : null,
            usage.input !== undefined ? React.createElement('span', null, '入 ' + formatTokens(usage.input)) : null,
            usage.output !== undefined ? React.createElement('span', null, '出 ' + formatTokens(usage.output)) : null,
          )
        : null

      const foot = selected
        ? React.createElement('div', { className: 'dsh-sc-foot' },
            usageLine,
            React.createElement('div', { className: 'dsh-sc-actions' },
              running
                ? React.createElement('button', {
                    className: 'dsh-sc-btn',
                    onClick: stopChat,
                    title: '停止这条侧对话的当前回合（等价主对话的停止）',
                  }, '停止')
                : null,
              React.createElement('button', {
                className: 'dsh-sc-btn',
                onClick: bringBack,
                disabled: bringingBack,
                title: '让侧对话总结自己的内容，以折叠提示行注入主对话',
              }, bringingBack ? '总结中…' : '带回主对话'),
              React.createElement('button', {
                className: 'dsh-sc-btn',
                onClick: () => closeChat(selected.id),
                title: '归档该侧对话（按 DSH 归档逻辑：停止运行并进归档列表，可在归档里找回）',
              }, '归档'),
            ),
            React.createElement('div', { className: 'dsh-sc-input' },
              React.createElement('input', {
                value: input,
                placeholder: '输入消息…',
                onChange: (e) => setInput(e.target.value),
                onKeyDown: (e) => {
                  // 输入法组词中按 Enter 是上屏候选字，不应发送消息（macOS/Windows IME 同款判断）。
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) send()
                },
              }),
              React.createElement('button', {
                className: 'dsh-sc-btn primary',
                onClick: send,
                disabled: !input.trim() || bringingBack,
              }, '发送'),
            ),
          )
        : null

      const toggleAutoHide = (value) => {
        setAutoHide(value)
        writeAutoHide(value)
      }
      const commitModelParams = (next) => {
        setModelParams(next)
        writeModelParams(next)
      }
      const settingsPage = view === 'settings'
        ? React.createElement(SettingsPage, {
            models,
            params: modelParams,
            onParams: commitModelParams,
            autoHide,
            onAutoHide: toggleAutoHide,
          })
        : null
      const nextModel = parseSelection(nextSelection)
      const nextModelLabel = models.find((group) => group.provider === nextModel?.provider)
        ?.models.find((model) => model.id === nextModel?.model)?.name
      const draftModel = nextModelLabel || nextModel?.model || '跟随主对话'
      const optionFields = (disabled) => React.createElement('fieldset', { className: 'dsh-sc-option-fields', disabled },
        React.createElement('label', null, '上下文', inheritPicker),
        picker && React.createElement('label', null, '模型', picker),
        effortPicker && React.createElement('label', null, '推理强度', effortPicker))
      const listPage = view === 'list' ? React.createElement('div', { className: 'dsh-sc-listpage' },
        React.createElement('details', { className: 'dsh-sc-options' },
          React.createElement('summary', { className: 'dsh-sc-options-toggle' },
            sideIcon('chevron'), '新建选项',
            React.createElement('span', { className: 'dsh-sc-option-value' },
              inheritLabels[nextInherit] + ' · ' + draftModel)),
          optionFields(creating),
          inline ? React.createElement('p', { className: 'dsh-sc-draft-note' },
            draftSession ? '已有空白侧聊会保留；这些设置用于下一条。' : '设置用于下一条新准备的侧聊。') : null),
        list) : null

      const nativeBody = useNative
        ? React.createElement(NativeChat, {
            key: nativeId,
            tabProps: props,
            mainSessionId: sessionId,
            chatId: nativeId,
            draft: view === 'draft',
            onFail: (msg, permanent) => {
              const failedId = nativeId
              if (permanent) {
                nativeBroken = true
                setNativeFailed(true)
              } else {
                setFailedChats((cur) => Object.assign({}, cur, { [failedId]: true }))
              }
              // 自绘视图接管：问答由本插件接，不再让给 DSH 原生卡片
              host.call('sidechat/focus', { mainSessionId: sessionId, id: failedId, native: false, leave: true }).catch(() => {})
              setNotice(msg)
            },
          })
        : null

      const noticeBar = notice
        ? React.createElement('div', { className: isErrorText(notice) ? 'dsh-sc-error' : 'dsh-sc-notice', role: isErrorText(notice) ? 'alert' : 'status' }, notice)
        : (inline && view === 'chat' && nativeMissing
            ? React.createElement('div', { className: 'dsh-sc-notice' }, '原生对话视图未启用：当前环境缺少 ' + nativeMissing)
            : null)

      const selectedError = selected && selected.error
        ? React.createElement('div', { className: 'dsh-sc-error' }, '该侧对话出错：' + selected.error)
        : null

      if (inline) {
        const draft = view === 'draft'
        const retryDraft = () => {
          setNotice('')
          if (nativeId) {
            setNativeFailed(false)
            nativeBroken = false
            setFailedChats((cur) => Object.assign({}, cur, { [nativeId]: false }))
          } else {
            setDraftAttempt((value) => value + 1)
          }
        }
        const draftHeader = React.createElement('div', { className: 'dsh-sc-draft-tools' },
          React.createElement('button', {
            className: 'dsh-sc-btn', type: 'button',
            title: '侧边对话列表', 'aria-label': '侧边对话列表',
            onClick: () => { setNotice(''); setView('list') },
          }, sideIcon('list')))
        const draftWaiting = draft && !useNative && React.createElement('div', { className: 'dsh-sc-list-empty' },
          nativeMissing ? '当前环境不支持右栏原生聊天。'
            : creating || (!notice && !nativeId) ? '正在打开侧边对话…'
              : React.createElement('button', { className: 'dsh-sc-btn', type: 'button', onClick: retryDraft }, '重试'))
        return React.createElement('div', { className: 'dsh-sc-tabbody' },
          draft ? draftHeader : head,
          listPage,
          settingsPage,
          noticeBar,
          selectedError,
          draftWaiting,
          useNative ? nativeBody : view === 'chat' ? body : null,
          useNative ? null : view === 'chat' ? foot : null,
        )
      }

      return React.createElement('div', {
        id: 'dsh-sidechat-panel',
        className: dragging ? 'dragging' : null,
        style: { width: width + 'px' },
        // macOS 隐藏标题栏：面板常驻在窗口顶部，必须显式声明「不是拖拽区」，
        // 否则点住按钮会变成拖动窗口，按钮永远收不到 click。
        'data-window-drag-exclude': '',
      },
        resizer,
        head,
        listPage,
        settingsPage,
        noticeBar,
        selectedError,
        view === 'chat' ? body : null,
        view === 'chat' ? foot : null,
      )
    }

    /**
     * 设置页：通用开关 + 按模型参数。
     * 参数存在浏览器本地（localStorage），新建侧对话 / 切换模型时按模型套用：
     *   推理强度 —— 新建时写进路由；切换已有侧对话的模型时同样套用；
     *   输出上限 —— 只在新建时生效（DSH 的输出上限在 agent 创建后不能再改）。
     */
    const TOKEN_PRESETS = [4096, 8192, 16384, 32768, 65536]
    const tokenText = (n) => (n >= 1024 && n % 1024 === 0 ? (n / 1024) + 'K' : String(n))
    function SettingsPage(p) {
      const models = p.models
      const params = p.params
      const [editKey, setEditKey] = React.useState('')
      const [info, setInfo] = React.useState(null)
      const [effort, setEffort] = React.useState('')
      const [maxText, setMaxText] = React.useState('')

      const nameOfKey = (key) => {
        const at = key.indexOf('::')
        const provider = key.slice(0, at)
        const id = key.slice(at + 2)
        for (const group of models) {
          if (group.provider !== provider) continue
          const found = group.models.find((m) => m.id === id)
          if (found) return { name: found.name || id, provider: group.name || provider }
        }
        return { name: id, provider }
      }

      const startEdit = (key) => {
        const saved = key ? params[key] : undefined
        setEditKey(key)
        setEffort((saved && saved.effort) || '')
        setMaxText(saved && saved.maxTokens ? String(saved.maxTokens) : '')
      }

      // 编辑中的模型：按需查它的推理档位
      React.useEffect(() => {
        setInfo(null)
        const at = editKey.indexOf('::')
        if (at <= 0) return undefined
        let alive = true
        host.call('sidechat/model-info', { provider: editKey.slice(0, at), model: editKey.slice(at + 2) })
          .then((res) => { if (alive) setInfo(res && res.ok ? (res.info || {}) : {}) })
          .catch(() => { if (alive) setInfo({}) })
        return () => { alive = false }
      }, [editKey])

      const efforts = info && info.reasoning && Array.isArray(info.reasoning.efforts) ? info.reasoning.efforts : []
      const defaultEffort = info && info.reasoning ? info.reasoning.defaultEffort : undefined
      const maxValue = maxText.trim() === '' ? undefined : Number(maxText)
      const maxValid = maxValue === undefined || (Number.isSafeInteger(maxValue) && maxValue > 0 && maxValue <= 10000000)

      const save = () => {
        if (!editKey || !maxValid) return
        const next = Object.assign({}, params)
        const entry = {}
        if (effort) entry.effort = effort
        if (maxValue !== undefined) entry.maxTokens = maxValue
        if (entry.effort || entry.maxTokens) next[editKey] = entry
        else delete next[editKey]
        p.onParams(next)
        startEdit('')
      }
      const remove = (key) => {
        const next = Object.assign({}, params)
        delete next[key]
        p.onParams(next)
        if (editKey === key) startEdit('')
      }

      const savedKeys = Object.keys(params)
      const editing = editKey ? nameOfKey(editKey) : null

      const switchRow = React.createElement('label', { className: 'dsh-sc-switchrow' },
        React.createElement('span', { className: 'dsh-sc-switchrow-text' },
          React.createElement('div', { className: 'dsh-sc-switchrow-name' }, '自动隐藏侧对话'),
          React.createElement('p', { className: 'dsh-sc-card-sub' },
            p.autoHide ? '侧对话不会出现在 DSH 的会话列表里' : '侧对话会像普通会话一样出现在会话列表里')),
        React.createElement('input', {
          type: 'checkbox',
          className: 'dsh-sc-switch',
          checked: p.autoHide,
          onChange: (e) => p.onAutoHide(e.target.checked),
        }))

      const editor = editing
        ? React.createElement('div', { className: 'dsh-sc-editor' },
            React.createElement('div', { className: 'dsh-sc-editor-name' }, editing.name),
            React.createElement('div', { className: 'dsh-sc-editor-sub' }, editing.provider),
            React.createElement('div', { className: 'dsh-sc-field' },
              React.createElement('div', { className: 'dsh-sc-field-label' },
                '推理强度',
                React.createElement('small', null, info === null ? '读取中…' : efforts.length ? '留空 = 跟随模型默认' : '')),
              efforts.length
                ? React.createElement('div', { className: 'dsh-sc-opts' },
                    React.createElement('button', {
                      className: 'dsh-sc-opt' + (effort === '' ? ' on' : ''),
                      onClick: () => setEffort(''),
                    }, defaultEffort ? '默认（' + defaultEffort + '）' : '默认'),
                    efforts.map((e) => React.createElement('button', {
                      key: e.id,
                      className: 'dsh-sc-opt' + (effort === e.id ? ' on' : ''),
                      onClick: () => setEffort(e.id),
                    }, e.name || e.id)))
                : info === null
                  ? null
                  : React.createElement('div', { className: 'dsh-sc-card-sub' }, '这个模型没有可调的推理强度')),
            React.createElement('div', { className: 'dsh-sc-field' },
              React.createElement('div', { className: 'dsh-sc-field-label' },
                '输出上限（tokens）',
                React.createElement('small', null, '留空 = 跟随主对话 · 仅新建时生效')),
              React.createElement('input', {
                className: 'dsh-sc-field-input',
                inputMode: 'numeric',
                placeholder: '例如 8192',
                value: maxText,
                style: maxValid ? undefined : { borderColor: 'var(--dsw-alias-state-error-primary)' },
                onChange: (e) => setMaxText(e.target.value.replace(/[^0-9]/g, '')),
              }),
              React.createElement('div', { className: 'dsh-sc-opts' },
                TOKEN_PRESETS.map((n) => React.createElement('button', {
                  key: n,
                  className: 'dsh-sc-opt' + (maxValue === n ? ' on' : ''),
                  onClick: () => setMaxText(String(n)),
                }, tokenText(n))))),
            React.createElement('div', { className: 'dsh-sc-editor-actions' },
              React.createElement('button', { className: 'dsh-sc-btn', onClick: () => startEdit('') }, '取消'),
              React.createElement('button', {
                className: 'dsh-sc-btn primary',
                onClick: save,
                disabled: !maxValid,
              }, '保存')))
        : null

      const picker = models.length === 0
        ? React.createElement('div', { className: 'dsh-sc-set-empty' }, '暂时拿不到模型目录，稍后再来')
        : React.createElement('select', {
            className: 'dsh-sc-set-select',
            'aria-label': '选择要设置参数的模型',
            value: '',
            onChange: (e) => {
              if (e.target.value) startEdit(e.target.value)
            },
          },
            React.createElement('option', { value: '' }, '＋ 选择一个模型来设置参数…'),
            models.map((group) => React.createElement('optgroup', { key: 'provider:' + group.provider, label: group.name },
              group.models.map((model) => React.createElement('option', {
                key: group.provider + '::' + model.id,
                value: group.provider + '::' + model.id,
              }, model.name + (params[group.provider + '::' + model.id] ? '  ✓' : ''))))))

      const savedList = savedKeys.length === 0
        ? (editing ? null : React.createElement('div', { className: 'dsh-sc-set-empty' },
            '还没有给任何模型单独设置参数\n没设置的模型照旧跟随主对话 / 模型默认'))
        : React.createElement('div', { className: 'dsh-sc-mlist' },
            savedKeys.map((key) => {
              const label = nameOfKey(key)
              const item = params[key]
              return React.createElement('div', { key, className: 'dsh-sc-mrow' },
                React.createElement('div', { className: 'dsh-sc-mrow-main' },
                  React.createElement('span', { className: 'dsh-sc-mrow-name', title: label.provider + ' / ' + label.name }, label.name),
                  React.createElement('div', { className: 'dsh-sc-mrow-tags' },
                    item.effort ? React.createElement('span', { className: 'dsh-sc-chip' }, '推理 ' + item.effort) : null,
                    item.maxTokens ? React.createElement('span', { className: 'dsh-sc-chip' }, '输出 ' + tokenText(item.maxTokens)) : null)),
                React.createElement('button', { className: 'dsh-sc-mrow-btn', onClick: () => startEdit(key) }, '编辑'),
                React.createElement('button', { className: 'dsh-sc-mrow-btn danger', title: '清除这个模型的参数', onClick: () => remove(key) }, '清除'))
            }))

      return React.createElement('div', { className: 'dsh-sc-set' },
        React.createElement('div', { className: 'dsh-sc-card' }, switchRow),
        React.createElement('div', { className: 'dsh-sc-card' },
          React.createElement('div', { className: 'dsh-sc-card-title' }, '按模型设置参数'),
          React.createElement('p', { className: 'dsh-sc-card-sub' },
            '给不同模型各记一套默认参数：新建侧对话、或把侧对话切到这个模型时自动套用。'),
          picker,
          editor,
          savedList))
    }

    /** 官方右侧栏 tab 正文：复用同一套内容，只是不再浮在页面上。 */
    function SideChatTabBody(props) {
      const info = typeof props.useTabInfo === 'function' ? props.useTabInfo() : undefined
      if (info?.tab?.visible === false) return null
      return React.createElement(SidePanel, Object.assign({}, props, { inline: true, key: props.sessionId }))
    }

    /** 右栏「开始」页里的入口框图标（与同排其它条目的 22/26px 描边图标同款）。 */
    function SideChatGlyph(props) {
      const size = (props && props.size) || 22
      return React.createElement('svg', {
        width: size, height: size, viewBox: '0 0 22 22', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round',
        className: props && props.className, 'aria-hidden': 'true', focusable: 'false',
      },
        React.createElement('rect', { x: 2.6, y: 3.6, width: 16.8, height: 14.8, rx: 3.2 }),
        React.createElement('line', { x1: 13.2, y1: 3.6, x2: 13.2, y2: 18.4 }),
        React.createElement('path', { d: 'M15.9 8.6l2 2-2 2' }),
      )
    }

    function sideIcon(name) {
      const paths = {
        add: 'M8 3v10M3 8h10',
        back: 'M12.5 8h-9m4-4-4 4 4 4',
        chevron: 'm6.5 4.5 3.5 3.5-3.5 3.5',
        edit: 'm3.2 10.8-.7 2.7 2.7-.7 7.5-7.5-2-2Zm6.5-6.5 2 2',
        list: 'M3 4h10M3 8h10M3 12h7',
        settings: 'M3 4h10M3 8h10M3 12h10M6 2.5v3M10 6.5v3M6 10.5v3',
      }
      return React.createElement('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.35, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false',
      }, React.createElement('path', { d: paths[name] }))
    }

    // ---- Slot 注册 ----
    slots.inject('conversation.session.header.actions', () => slots.register(
      { name: 'conversation.session.header.actions', id: 'sidechat-toggle', order: 30 },
      SideToggle,
    ))
    // 浮层兜底：右栏不可用时仍可用（shell.overlay 的 standardProps 自带 useSessions）。
    slots.inject('shell.overlay', () => slots.register(
      { name: 'shell.overlay', id: 'sidechat-panel', order: 100 },
      SidePanel,
    ))

    // ---- 官方右侧栏 tab 类型（ctx.sidebarRightTabs + ctx.sidebarRight）----
    // 右栏服务可能比本插件晚就绪，用 ctx.inject 等它就绪，不阻塞插件启动；
    // 服务缺失时只保留浮层面板。
    if (typeof ctx.inject === 'function') {
      ctx.inject(['sidebarRight', 'sidebarRightTabs'], (scope) => {
        const right = scope.sidebarRight || (scope.get && scope.get('sidebarRight'))
        const tabs = scope.sidebarRightTabs || (scope.get && scope.get('sidebarRightTabs'))
        if (!right || !tabs) return
        sidebarRightApi = right
        scope.effect(() => tabs.register({
          id: SIDEBAR_TAB_KIND,
          kind: SIDEBAR_TAB_KIND,
          title: () => '侧边对话',
          // 右栏「开始」页里的入口框：点一下就把「开始」换成侧边对话页。
          guide: [{
            id: 'sidechat',
            order: 35,
            title: () => '侧边对话',
            description: () => '并行 agent 会话，独立上下文',
            icon: SideChatGlyph,
          }],
        }), 'side-chat: sidebar tab type')
        // 声明一个私有子席位以获得 SessionProvider（原生对话要用）；
        // 注册被拒时退回不带子席位的注册，面板照旧用自绘视图。
        slots.inject('sidebar.right.pane.tab', () => {
          try {
            return slots.register({
              name: 'sidebar.right.pane.tab',
              key: SIDEBAR_TAB_KIND,
              // 不能用 DSH 自带的 'sidebar.chat.conversation'：槽位名全局唯一，重名声明会让后注册的一方抛错，
              // 连带弄坏官方「子智能体右栏聊天」。这里的子席位只是用来换取 SessionProvider，从不渲染。
              children: { 'dsh-side-chat.unused': { kind: 'single', scope: 'session' } },
            }, SideChatTabBody)
          } catch (err) {
            console.error('[side-chat] 原生对话子席位不可用，使用自绘视图', err)
            return slots.register({ name: 'sidebar.right.pane.tab', key: SIDEBAR_TAB_KIND }, SideChatTabBody)
          }
        })
      })
    }
  },
}
