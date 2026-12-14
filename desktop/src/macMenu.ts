import { app, Menu, type MenuItemConstructorOptions } from 'electron';

export interface MacMenuCallbacks {
  sendAction: (action: string) => void;
  onSelectEngineRoot: () => void;
}

export function installMacAppMenu(callbacks: MacMenuCallbacks): void {
  const isMac = process.platform === 'darwin';
  const send = (action: string) => () => callbacks.sendAction(action);

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const, label: '关于 Video Studio' },
              { type: 'separator' as const },
              {
                label: '指定 video-studio 引擎目录…',
                click: () => callbacks.onSelectEngineRoot(),
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const, label: '隐藏 Video Studio' },
              { role: 'hideOthers' as const, label: '隐藏其他' },
              { role: 'unhide' as const, label: '显示全部' },
              { type: 'separator' as const },
              { role: 'quit' as const, label: '退出 Video Studio' },
            ],
          },
        ]
      : []),
    {
      label: '文件',
      submenu: [
        { label: '打开工程文件夹…', accelerator: 'CmdOrCtrl+O', click: send('open-project') },
        { label: '工程库 (Project Hub)', accelerator: 'CmdOrCtrl+Shift+O', click: send('open-hub') },
        { type: 'separator' },
        { label: '在 Finder 中打开当前工程目录', accelerator: 'CmdOrCtrl+Shift+F', click: send('open-project-dir') },
        { label: '打开发布指导 HTML', accelerator: 'CmdOrCtrl+Shift+P', click: send('open-publish-guide') },
        { type: 'separator' },
        { label: '导出与构建…', accelerator: 'CmdOrCtrl+E', click: send('export') },
        { type: 'separator' },
        isMac ? { role: 'close', label: '关闭窗口' } : { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销微剪 (JSON)', accelerator: 'CmdOrCtrl+Alt+Z', click: send('undo') },
        { label: '重做微剪 (JSON)', accelerator: 'CmdOrCtrl+Alt+Shift+Z', click: send('redo') },
        { type: 'separator' },
        { role: 'undo', label: '文本撤销' },
        { role: 'redo', label: '文本重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '拷贝' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '全片审阅', accelerator: 'CmdOrCtrl+1', click: send('view-full') },
        { label: '变更对比 (Diff)', accelerator: 'CmdOrCtrl+2', click: send('view-diff') },
        { label: '分镜总览墙', accelerator: 'CmdOrCtrl+3', click: send('view-storyboard') },
        { label: '多轨时间线视图 (NLE)', accelerator: 'CmdOrCtrl+4', click: send('view-timeline') },
        { type: 'separator' },
        { label: '高级微剪面板（默认隐藏）', accelerator: 'CmdOrCtrl+\\', click: send('toggle-edit-tab') },
        { label: '后台构建任务抽屉', accelerator: 'CmdOrCtrl+J', click: send('toggle-jobs') },
        { type: 'separator' },
        { role: 'reload', label: '重新载入界面' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '进入全屏幕' },
      ],
    },
    {
      label: '播放',
      submenu: [
        { label: '播放 / 暂停', click: send('play-pause') },
        { label: '跳到上一幕', click: send('prev-scene') },
        { label: '跳到下一幕', click: send('next-scene') },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'zoom', label: '缩放' },
        ...(isMac ? [{ type: 'separator' as const }, { role: 'front' as const, label: '前置全部窗口' }] : []),
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}
