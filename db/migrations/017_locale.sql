-- Each person's language for the app's own text: Bahasa Indonesia (default) or English. The printed form and the
-- public QR pages stay Indonesian either way.
alter table app_user add column locale text not null default 'id' check (locale in ('id', 'en'));
