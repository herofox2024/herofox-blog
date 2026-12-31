/**
 * 音乐播放器配置（文章页侧栏挂件）
 *
 * 数据源为 Meting API，把网易云 / QQ 音乐 / 酷狗的歌单转成可播放直链。
 * 例外：type 为 radio（播客 / 电台）时走自家代理 /api/music/radio，
 *       因为 Meting 不支持电台，而网易云又不给 CORS 头。
 * 填写 id 后，文章页右侧侧栏才会出现音乐挂件；留空则不渲染。
 *
 * id 取法：网易云音乐 → 打开歌单 → 地址栏
 *   https://music.163.com/#/playlist?id=17861409418
 *                                          └──────┬──────┘
 *                                           歌单 ID
 *
 *       播客 / 电台 → 地址栏
 *   https://music.163.com/radio?id=1481621998&userid=...
 *                                └──────┬──────┘
 *                                   电台 ID
 */
export const MUSIC_CONFIG = {
  /** 是否启用音乐挂件（id 为空时自动关闭） */
  enable: true,
  /** 音乐平台：netease | tencent | kugou | xiami | baidu */
  server: 'netease',
  /** 资源类型：playlist | song | album | artist | radio */
  type: 'playlist',
  /** 歌单 / 单曲 / 专辑 / 电台 ID */
  id: '17610268852',
  /** 初始音量 0–1 */
  defaultVolume: 0.7,
  /**
   * 播客（type 为 radio）取最近几期，其它类型忽略。
   * 播客一期通常 1–2 小时，取太多侧栏列表会拉得很长。
   */
  radioLimit: 10,
} as const;

/** 是否实际渲染挂件 */
export function musicEnabled(): boolean {
  return MUSIC_CONFIG.enable && MUSIC_CONFIG.id.trim().length > 0;
}
