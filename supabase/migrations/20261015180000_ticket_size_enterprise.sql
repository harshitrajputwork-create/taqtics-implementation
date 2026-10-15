-- The largest account tier is now called Enterprise (201 or more locations).
UPDATE public.clients SET ticket_size = 'Enterprise' WHERE ticket_size = 'XL';
UPDATE public.trial_accounts SET company_size = 'Enterprise' WHERE company_size = 'XL';
