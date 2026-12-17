-- v2.8.2 心跳签名：访客心跳令牌只存 SHA-256 哈希。首次心跳由服务端
-- 签发令牌（明文只回这一次），之后心跳/邀请回应必须出示，冒充他人
-- visitorId 读邀请、刷在线状态一律拒绝。旧行哈希为空，升级后首次
-- 心跳认领签发（一次性窗口）。
ALTER TABLE visitor_sessions ADD COLUMN heartbeat_token_hash TEXT NOT NULL DEFAULT '';
