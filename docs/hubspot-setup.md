# HubSpot setup

The HubSpot logs tab uses one HubSpot private app. A HubSpot admin does the first two steps; nobody else needs to see the token.

1. In HubSpot go to Settings, Integrations, Private Apps, Create a private app. Name it "Taqtics Implementation".
2. On the Scopes tab add:
   - `crm.objects.deals.read`, `crm.objects.deals.write`
   - `crm.objects.companies.read`, `crm.objects.companies.write`
   - `crm.objects.contacts.read`, `crm.objects.contacts.write`
   - `crm.objects.owners.read`
   - `sales-email-read` (email bodies)
   - pipeline read (`crm.schemas.deals.read`, or whatever HubSpot asks for)

   Create the app and copy its access token.
3. In Vercel, Project Settings, Environment Variables, add `HUBSPOT_ACCESS_TOKEN` for Production and Preview. For local use, add `HUBSPOT_ACCESS_TOKEN=...` to `.env.local`.
4. Redeploy so the new variable is picked up.
5. In the app, open Settings, Configuration and pick a HubSpot user for each Sales SPOC.

Until the token is set, the tab shows "HubSpot is not connected" and notes save as usual.
