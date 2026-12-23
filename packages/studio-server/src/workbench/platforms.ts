import type { PublishPlatformSpec } from "./types.js";

export const PLATFORM_SPECS: readonly PublishPlatformSpec[] = [
  {
    id: "douyin",
    name: "抖音",
    titleLimit: 30,
    covers: ["3:4", "4:3"],
    preferPortrait: true,
    creatorUrl: "https://creator.douyin.com/creator-micro/content/upload",
  },
  {
    id: "xiaohongshu",
    name: "小红书",
    titleLimit: 20,
    covers: ["3:4"],
    preferPortrait: true,
    creatorUrl: "https://creator.xiaohongshu.com/publish/publish?target=video",
  },
  {
    id: "wechat_channels",
    name: "视频号",
    titleLimit: 16,
    covers: ["3:4"],
    preferPortrait: true,
    creatorUrl: "https://channels.weixin.qq.com/platform/post/create",
  },
  {
    id: "bilibili",
    name: "B 站",
    titleLimit: 80,
    covers: ["16:9"],
    preferPortrait: false,
    creatorUrl: "https://member.bilibili.com/platform/upload/video/frame",
  },
  {
    id: "youtube",
    name: "YouTube",
    titleLimit: 100,
    covers: ["16:9"],
    preferPortrait: false,
    creatorUrl: "https://studio.youtube.com/",
  },
];
