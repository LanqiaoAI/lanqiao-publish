import type { PublishPlatform } from '@shared/types'

export interface PlatformSelectors {
  /** URL fragments that mean the session is gone. */
  loginUrlExclude: string[]
  loginMarkers: string[]
  /**
   * Optional control that opens the platform's login dialog. Bilibili lands on
   * the public homepage and only shows the QR/password dialog after clicking
   * the header's 登录 entry; the other platforms navigate straight to a login page.
   */
  loginEntry?: string[]
  nickname: string[]
  videoFileInput: string[]
  imageFileInput: string[]
  uploadFailureText: string[]
  titleInput: string[]
  descriptionInput: string[]
  coverTrigger: string[]
  coverConfirm: string[]
  publishButton: string[]
  successText: string[]
  /** URL fragment of the upload page; leaving it can count as success. */
  uploadUrlMarker: string
}

export const VERIFICATION_TEXT = [
  'text=/短信验证码|接收短信验证码|语音验证码|短语验证码|请输入验证码|输入验证码|手机验证码|获取验证码|发送验证码|发送短信验证码|安全验证|验证手机号|验证码错误/',
  'text=/身份验证|验证身份|手机号验证|请完成验证|完成验证|人机验证|安全校验/',
  'text=/滑块验证|拖动滑块|请拖动/',
]

export const VERIFICATION_INPUT = [
  'input[placeholder*="验证码"]',
  'input[placeholder*="输入验证码"]',
  'input[placeholder*="验证"]',
  'input[maxlength="6"]',
  'input[maxlength="4"]',
]

/** Buttons that only appear next to a verification code input or captcha. */
export const VERIFICATION_ACTION = [
  'button:has-text("获取验证码")',
  'button:has-text("发送验证码")',
  'button:has-text("发送短信验证码")',
  'button:has-text("验证")',
  'button:has-text("确认")',
]

/** Slider / captcha containers are unambiguous on their own. */
export const VERIFICATION_CONTAINER = [
  'iframe[src*="captcha"]',
  'iframe[src*="verify"]',
  '[class*="captcha"]',
  '[id*="captcha"]',
  '[class*="geetest"]',
]

const VIDEO_FILE_INPUT = ['input[type="file"][accept*="video"]', 'input[type="file"]']
const IMAGE_FILE_INPUT = ['input[type="file"][accept*="image"]', 'input[type="file"]']
const UPLOAD_FAILURE = ['text=/上传失败|视频上传失败|文件上传失败/']

export const SELECTORS: Record<PublishPlatform, PlatformSelectors> = {
  douyin: {
    loginUrlExclude: ['login', 'passport'],
    // Keep this narrow: the generic `[class*="avatar"]` also matches elements
    // on the post-scan verification page, which used to end the login early.
    loginMarkers: ['#header-avatar', '.creator-avatar', 'input[type="file"]'],
    nickname: ['#header-avatar', '.creator-avatar', '.account-name', '.nickname', '.user-name', '.userName', '[class*="nickname"]', '[class*="userName"]'],
    videoFileInput: VIDEO_FILE_INPUT,
    imageFileInput: IMAGE_FILE_INPUT,
    uploadFailureText: UPLOAD_FAILURE,
    titleInput: [
      'input[placeholder*="填写作品标题"]',
      'input[placeholder*="标题"]',
      'input[placeholder*="作品"]',
      'textarea[placeholder*="标题"]',
    ],
    descriptionInput: [
      'textarea[placeholder*="描述"]',
      'textarea[placeholder*="简介"]',
      'textarea[placeholder*="作品"]',
      'div[contenteditable="true"]',
    ],
    coverTrigger: ['text="选择封面"', 'text=/选择封面|设置封面|编辑封面/'],
    coverConfirm: ['button:has-text("确定")', 'button:has-text("确认")', 'button:has-text("保存")'],
    publishButton: [
      'button.primary:text-is("发布")',
      'button[class*="primary"]:text-is("发布")',
      'button[class*="button-"]:text-is("发布")',
      '#popover-tip-container button:text-is("发布")',
      'button:text-is("发布")',
      'button[class*="primary"]:has-text("发布")',
      'button:has-text("确定发布")',
      'button:has-text("发布")',
    ],
    successText: ['text="发布成功"', 'text="作品发布成功"', 'text="已发布"', 'text=/发布成功|已发布/'],
    uploadUrlMarker: '/creator-micro/content/upload',
  },
  kuaishou: {
    loginUrlExclude: ['login', 'passport'],
    loginMarkers: ['[class*="avatar"]', '.user-avatar', '.user-name', '[class*="upload"]'],
    nickname: ['img.user-image', '.user-name', '.user-info', '[class*="userName"]', '[class*="nickname"]', '[class*="avatar"]'],
    videoFileInput: VIDEO_FILE_INPUT,
    imageFileInput: IMAGE_FILE_INPUT,
    uploadFailureText: UPLOAD_FAILURE,
    titleInput: [
      'input[placeholder*="标题"]',
      'input[placeholder*="作品标题"]',
      'input[type="text"][placeholder*="标题"]',
      'textarea[placeholder*="标题"]',
    ],
    descriptionInput: [
      '#work-description-edit',
      'div#work-description-edit',
      'div[class*="_description_"]',
      'div[contenteditable="true"][placeholder*="添加合适的话题"]',
      'div[contenteditable][data-placeholder*="描述"]',
      'div[contenteditable="true"][id*="description"]',
      'div[contenteditable="true"][id*="work-description"]',
      'div[contenteditable="true"]',
    ],
    coverTrigger: [
      'div[class*="_cover-full-editor"]:has-text("封面设置")',
      'div[class*="_cover-full-editor"]',
      'text=/封面设置|更换封面|编辑封面/',
    ],
    coverConfirm: ['button:has-text("确定")', 'button:has-text("确认")', 'button:has-text("保存")', 'button:has-text("完成")'],
    publishButton: [
      'div:text-is("发布")',
      'div:has-text("发布"):not(:has-text("发布作品"))',
      'button:text-is("发布")',
      'button:has-text("发布")',
      'button:has-text("立即发布")',
      'button:has-text("确认发布")',
      'button:has-text("上传并发布")',
      'div[class*="publish"]:has-text("发布")',
      'span:text-is("发布")',
      'button[type="submit"]:has-text("发布")',
      'button[class*="publish"]',
      'button[class*="submit"]',
      '[role="button"]:has-text("发布")',
    ],
    successText: ['text="发布成功"', 'text="已发布"', 'text=/发布成功|已发布/'],
    uploadUrlMarker: '/article/publish/video',
  },
  shipin: {
    loginUrlExclude: ['login', 'passport', 'auth', 'qr', 'mp.weixin.qq.com'],
    loginMarkers: ['[class*="avatar"]', '.avatar', '.user-info'],
    nickname: ['.finder-nickname', '.nickname', '.user-name', '[class*="nickname"]', '[class*="userName"]', '[class*="avatar"]'],
    videoFileInput: VIDEO_FILE_INPUT,
    imageFileInput: IMAGE_FILE_INPUT,
    uploadFailureText: UPLOAD_FAILURE,
    titleInput: [
      'input[placeholder*="添加描述"]',
      'input[placeholder*="描述"]',
      'input[placeholder*="标题"]',
      'textarea[placeholder*="添加描述"]',
      'textarea[placeholder*="描述"]',
      'textarea[placeholder*="标题"]',
    ],
    descriptionInput: [
      'div[contenteditable][data-placeholder*="添加描述"]',
      'div[contenteditable][data-placeholder*="描述"]',
      'div[contenteditable="true"][data-placeholder*="添加描述"]',
      'div[contenteditable="true"][data-placeholder*="描述"]',
      '[class*="input-editor"][contenteditable]',
      '[class*="input-editor"]',
      'div[contenteditable][class*="editor"]',
      'div[contenteditable][class*="input"]',
      'div[contenteditable="true"]',
      'textarea[placeholder*="添加描述"]',
      'textarea[placeholder*="描述"]',
      'textarea[placeholder*="简介"]',
      'textarea[placeholder*="介绍"]',
    ],
    coverTrigger: [
      '*:has-text("个人主页和分享卡片") *:has-text("编辑")',
      'text="编辑"',
      'button:has-text("编辑")',
      'text=/设置封面|更换封面|编辑封面/',
    ],
    coverConfirm: ['button:has-text("确认")', 'button:has-text("确定")', 'button:has-text("保存")', 'button:has-text("完成")'],
    publishButton: [
      'button:has-text("发表")',
      'div:text-is("发表")',
      'button:has-text("发布")',
      'div[class*="publish"] button',
      'button[class*="publish"]',
      'div:text-is("发布")',
      'button:has-text("确定发布")',
    ],
    successText: ['text="发表成功"', 'text="发布成功"', 'text="已发表"', 'text=/发表成功|发布成功|已发表/'],
    uploadUrlMarker: '/platform/post/create',
  },
  xiaohongshu: {
    loginUrlExclude: ['login', 'passport', 'account'],
    loginMarkers: ['[class*="avatar"]', '.user-avatar', '.user-name', '[class*="upload"]'],
    nickname: ['.user-info .name-box', '.account-name', '.name-box', '.user-name', '[class*="nickname"]', '[class*="userName"]', '[class*="avatar"]'],
    videoFileInput: [
      'input.upload-input[type="file"][accept*=".mp4,.mov"]',
      'input.upload-input[type="file"]',
      'input[type="file"][accept*="video"]',
      'input[type="file"]',
    ],
    imageFileInput: IMAGE_FILE_INPUT,
    uploadFailureText: UPLOAD_FAILURE,
    titleInput: [
      'input[placeholder*="填写标题会有更多赞哦"]',
      'input[placeholder*="填写标题"]',
      'textarea[placeholder*="填写标题会有更多赞哦"]',
      'textarea[placeholder*="填写标题"]',
      'input[placeholder*="标题"]',
      'textarea[placeholder*="标题"]',
    ],
    descriptionInput: [
      'p[data-placeholder="输入正文描述，真诚有价值的分享予人温暖"]',
      'p[data-placeholder*="输入正文描述"]',
      'p[data-placeholder*="真诚有价值的分享予人温暖"]',
      'p.is-editor-empty[data-placeholder*="输入正文描述"]',
      'p[class*="is-editor-empty"][data-placeholder*="输入正文描述"]',
      'p[class*="is-empty"][data-placeholder*="输入正文描述"]',
      '[contenteditable] p[data-placeholder*="输入正文描述"]',
      '[contenteditable="true"] p[data-placeholder*="输入正文描述"]',
      'div[contenteditable="true"][data-placeholder*="输入正文描述"]',
      'div[contenteditable][data-placeholder*="描述"]',
      'div[contenteditable="true"]',
      'textarea[placeholder="输入正文描述，真诚有价值的分享予人温暖"]',
      'textarea[placeholder*="输入正文描述"]',
      'textarea[placeholder*="真诚有价值的分享予人温暖"]',
      'textarea[placeholder*="描述"]',
    ],
    coverTrigger: [
      'text="设置封面"',
      'div:has-text("设置封面")',
      'div.text:has-text("设置封面")',
      '*:has-text("封面") *:has-text("编辑")',
      '*:has-text("更换封面")',
      'button:has-text("编辑封面")',
      'button:has-text("更换封面")',
      'text=/设置封面|编辑封面|更换封面/',
    ],
    coverConfirm: ['button:has-text("确认")', 'button:has-text("确定")', 'button:has-text("保存")', 'button:has-text("完成")'],
    publishButton: [
      'button:has-text("发布")',
      'div[class*="publish"] button',
      'button[class*="submit"]',
      'button:has-text("立即发布")',
      'div:text-is("发布")',
      'button:has-text("发布笔记")',
    ],
    successText: ['text="笔记发布成功"', 'text="发布成功"', 'text=/笔记发布成功|发布成功/'],
    // Xiaohongshu moves to /publish/<id> while editing, so a URL change is not
    // a success signal. Rely on the success text instead.
    uploadUrlMarker: '',
  },
  bilibili: {
    loginUrlExclude: ['login', 'passport'],
    // Login state is primarily read from api.bilibili.com/x/web-interface/nav;
    // these markers are the DOM fallback once the header avatar renders.
    loginMarkers: ['.header-avatar-wrap', '.bili-avatar-img', '.header-entry-avatar', '.header-entry-mini'],
    loginEntry: ['.header-avatar-unlogin-entry', '.header-avatar-unlogin-wrap', 'text="登录"'],
    nickname: ['.header-avatar-wrap .bili-avatar-img', '.header-avatar-wrap', '.bili-avatar-img', '[class*="nickname"]'],
    // Scope strictly to the uploader: the page also contains avatar/cover file
    // inputs, and injecting the video into one of those fails silently.
    videoFileInput: [
      '.bcc-upload-wrapper input[type="file"][accept*="video"]',
      '.bcc-upload-wrapper input[type="file"]',
    ],
    imageFileInput: [
      '.cover-upload input[type="file"][accept*="image"]',
      '.bcc-dialog input[type="file"][accept*="image"]',
      'input[type="file"][accept*="image"]',
    ],
    uploadFailureText: ['text=/上传失败|视频上传失败|转码失败|网络错误/'],
    titleInput: [
      'input[placeholder*="稿件标题"]',
      'input[placeholder*="请输入标题"]',
      'input[placeholder*="标题"]',
    ],
    descriptionInput: ['.ql-editor[contenteditable="true"]', '.ql-editor', 'div[contenteditable="true"]'],
    coverTrigger: [
      '.cover-module-main .cover-img',
      '.cover-module-main .cover-empty',
      'text=/添加封面|更换封面|设置封面/',
    ],
    coverConfirm: [
      '.bcc-dialog .button.submit:has-text("完成")',
      '.bcc-dialog button:has-text("完成")',
      '.bcc-dialog .button.submit',
      'button:has-text("完成")',
    ],
    publishButton: [
      'button:has-text("立即投稿")',
      'div:has-text("立即投稿")',
      '.submit-add',
      'button:has-text("投稿")',
    ],
    successText: ['text=/投稿成功|稿件投递成功|已投稿|发布成功/'],
    // Leaving the upload frame after clicking 立即投稿 also counts as success.
    uploadUrlMarker: '/platform/upload/video/frame',
  },
}
