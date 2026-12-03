-- 056_pass_title_icon_and_daily_cap.sql (Universal title badge icon + daily task XP cap 1000)

UPDATE liveops_pass_virtual_assets
SET default_icon='title_badge', updated_at=UTC_TIMESTAMP(6)
WHERE asset_key='custom_permission';

UPDATE liveops_pass_seasons
SET daily_kill_xp_cap=1000
WHERE daily_kill_xp_cap=4000;
