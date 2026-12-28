-- A password set by an administrator (a new account or a reset) is temporary: the person must choose their own at the
-- next sign-in. Each person can also change their own password at any time (audited as PASSWORD_CHANGED).
alter table app_user add column must_change_password boolean not null default false;
