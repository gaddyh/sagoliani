-- Approved catalog prices for the stock-only storefront (December 30, 2026).
-- Applied before the frontend cutover: the live legacy storefront keeps
-- working, and any request captured in the transition window already uses
-- the approved prices. Omer prices are unchanged.
update public.product_sizes set price_ils = 120 where product_id = 'river-stones' and label = 'בינוני';
update public.product_sizes set price_ils = 185 where product_id = 'river-stones' and label = 'גדול';
update public.product_sizes set price_ils = 75 where product_id = 'river-stones' and label = 'קטן';
update public.product_sizes set price_ils = 78 where product_id = 'shay-bowl' and label = 'קוטר 14';
update public.product_sizes set price_ils = 88 where product_id = 'shay-bowl' and label = 'קוטר 18';
update public.product_sizes set price_ils = 98 where product_id = 'shay-bowl' and label = 'קוטר 20';
update public.product_sizes set price_ils = 165 where product_id = 'ella-platter' and label = 'מגש';
update public.product_sizes set price_ils = 175 where product_id = 'mika-plate' and label = 'צלחת';
update public.product_sizes set price_ils = 140 where product_id = 'gaddy-plate' and label = 'קוטר כ-25 ס״מ';
