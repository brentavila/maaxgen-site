---
title: "Google Ads missed $49,200 a month. The orders were on the phone."
description: "A client's Google Ads reported $37,800 for the month. Shopify showed $87,000. The missing sales were phone orders Google never saw, and the fix cost nothing."
publishDate: "2026-12-10"
category: "Advertising"
tags:
  - Google Ads
  - Shopify
  - Conversion tracking
draft: false
---

Google Ads reported $37,800 in revenue for the month. Shopify showed $87,000.

Same month. Same ads. The $49,200 gap was real money, and Google had no idea it existed.

This is not a reporting quirk. It is a tracking gap that quietly makes your advertising worse every month it goes unfixed, because Google keeps making decisions based on half the picture. If you sell high-ticket products and take orders by phone, this is worth 30 seconds of your time to check.

## Why Google never saw the sales

The client sells premium wood entry doors, around $3,500 each. A door at that price is not an impulse buy. Customers click the ad, browse the site, then call in with questions and order by phone.

In Shopify, a phone order is called a draft order. In Google's world, it does not exist at all.

Google only counts website checkouts. When a customer buys on your site, they land on a thank-you page, and Google's tracker on that page fires and records the sale. A phone order never loads the thank-you page, so the tracker never fires. Google concludes the ad did not work, even when it did.

For this client, phone orders were 45 percent of revenue, $39,600 a month. Year to date, phone orders total $408,000, more than the online store itself. Google was blind to the biggest sales channel in the business.

## Why the miss makes your ads worse

This is the part that costs real money. Google does not just report on the sales it can see. It learns from them.

When Google decides who should see your ads, it looks for more people like your past buyers. If it can only see the website buyers, it stops finding people like the phone buyers, who are nearly half your customers. Your ads get shown to the wrong people, performance drifts down, and you pay for the decline.

The return figures tell the story. Google thought each dollar of ad spend made $2.83. It really made $6.50. The ads were working more than twice as well as Google believed, and the business was making decisions, budgets, bids, and judgments about what to keep running, on the wrong number.

## Check your own numbers in 30 seconds

You do not need a new tool to find out if this is happening to you.

1. Open Shopify and write down total sales for the month.
2. Open Google Ads and write down revenue for the same month.
3. Compare them.

If Shopify is much higher and you take orders by phone, this is almost certainly happening to you. A small gap is normal. A large one is a tracking problem, not a marketing problem.

## The fix is free

No new software. No $300 a month tracking app. The fix uses three free tools that are already in the stack, connected in a simple chain.

**Step 1: Shopify catches every phone order on its own.** Shopify Flow, the free automation tool inside Shopify, watches for paid orders and picks out the phone orders. It knows them because they arrive as draft orders, not website checkouts.

**Step 2: The orders land in a simple spreadsheet.** Flow writes each phone order to a Google Sheet: order ID, email, phone, timestamp, value, and currency. Six fields, nothing more.

**Step 3: Google reads the spreadsheet every day.** Google Ads Data Manager connects to that sheet and matches each sale back to the ad that brought the customer. It uses the email and phone to make the match, and Google hashes both, so no customer details are shared in readable form. No click ID is required.

For this client, that chain now sends $39,600 a month in phone-order sales back to Google.

One safeguard matters. Run the new conversion action as Secondary, observe only, for seven days first, and backfill 30 days of history. Check that it does not double count sales Google already sees from the website. Only when the overlap is zero should you switch it to Primary. Getting this step wrong means paying for the same sale twice in your reporting, which is the opposite of the problem you are fixing.

## What the fix does not do

Honesty is part of the value here. The total gap was $49,200 a month, and the phone-order fix recovers $39,600 of it. The remaining $9,600 a month comes from other sources this workflow does not cover. The fix is worth doing, and it is not a complete picture on its own. If your numbers still show a gap after the phone orders are flowing, there is more to find.

## The next move

If you take phone orders, run the 30-second check this week. Compare one month of Shopify total sales to Google Ads revenue. If the gap is large, the fix above is free, and it starts with the numbers you already have.

If the gap is there and you would rather not build the connection yourself, that is the kind of thing we do. [Grade your ads](/ad-account-grader/) or [talk through the context](/contact/) and bring the two numbers with you.
