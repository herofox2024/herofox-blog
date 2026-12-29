/* CI 部署触发：修改此文件会触发 GitHub Actions 自动部署 */
export const SITE_TITLE = 'Herofox Blog';
export const SITE_DESCRIPTION = '看书、玩游戏，分享工作生活的小窝';
export const SITE_AUTHOR = 'Herofox';
export const SITE_LANG = 'zh-CN';

/** 站长在评论区回复时显示的身份名（在 /admin 页用它发表回复）。 */
export const SITE_ADMIN_NICK = 'Herofox';

/** 站点固定的标签（即使暂时没有文章也会显示在标签页）。 */
export const SITE_TAGS = ['随笔', '工作', '技术', '游戏', '推理'];

/** 站点起始日期（首个版本上线日），用于侧栏「运行天数」统计。 */
export const SITE_START_DATE = '2026-12-16';

/**
 * 版本信息直接取自 src/changelog.json 的最新一条，
 * 这样「更新 changelog」和「更新页脚版本号」是同一个动作，不会漏改。
 */
import changelog from './changelog.json';

const latest: { version: string; date: string; changes: string[] } = changelog.releases[0];

/** 页脚状态徽章：当前版本号与最近一次发布/部署日期。 */
export const SITE_VERSION = latest.version;
export const SITE_LAST_DEPLOY = latest.date;
