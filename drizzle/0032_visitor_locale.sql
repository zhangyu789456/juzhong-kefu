-- v2.8.0 多语言：会话访客语言（建会话归一化落库，欢迎语/自动回复按语言取文案）。
ALTER TABLE conversations ADD COLUMN locale TEXT NOT NULL DEFAULT 'zh-CN';
