-- Keep reviewed owners, suspensions and revocations intact across the GitHub rename.
UPDATE packages SET repository = 'moi-language/mpkg'
WHERE name = 'mpkg' AND repository = 'moislang/mpkg';
