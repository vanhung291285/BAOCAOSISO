-- Ánh xạ hồ sơ GVCN hiện có với tài khoản Supabase Auth.
-- Chỉ máy chủ được quản lý trạng thái cấp tài khoản.
BEGIN;

CREATE TABLE IF NOT EXISTS public.teacher_login_accounts (
    profile_id text PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    auth_user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    must_change_password boolean NOT NULL DEFAULT true,
    credential_version integer NOT NULL DEFAULT 1 CHECK (credential_version > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.teacher_login_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.teacher_login_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.teacher_login_accounts TO service_role;

COMMIT;
