// 聚众客服 —— PM2 守护配置
// 用法（在仓库根目录，先 bun install && bun run build）：
//   pm2 start ecosystem.config.cjs
//   pm2 save && pm2 startup   # 开机自启（按提示再执行它输出的命令）
// 升级：git pull && bun install && bun run build && pm2 restart juzhong-kefu
// 环境变量优先读根目录 .env（Bun 自动加载），这里只兜底端口与数据目录。
module.exports = {
  apps: [
    {
      name: "juzhong-kefu",
      script: "server.bundle.mjs",
      interpreter: "bun",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      // 防重启循环：10 秒内连续崩溃超过 5 次即停，不再无限重拉
      min_uptime: "10s",
      max_restarts: 5,
      restart_delay: 3000,
      max_memory_restart: "512M",
      // 优雅停机：给在途请求收尾时间（运行器收到信号后等最多 10 秒）
      kill_timeout: 15000,
      env: {
        PORT: 3000,
        DATA_DIR: "./data",
      },
    },
  ],
};
