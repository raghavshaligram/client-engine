# Client Engine mail relay

Client Engine runs on Cloudflare. Hostinger keeps its mail servers on Cloudflare's network, and Cloudflare does not let a
Worker open a mail connection into its own network. This tiny service runs somewhere else and carries that one connection.

- It accepts requests only with the secret `RELAY_KEY`, and only for `smtp.hostinger.com` and `imap.hostinger.com`.
- It stores nothing: no passwords, no emails.

## Put it online (Vercel, free)

1. vercel.com → Add New → Project → import this repository.
2. Root Directory: `relay`. Framework: Other. No build command.
3. Environment variable `RELAY_KEY`: the value in `client-engine-relay-key.txt`.
4. Deploy. The relay's address is `https://<your-project>.vercel.app/api/mail`.

Netlify works too: deploy the `relay` folder and set the same variable. The address is `https://<site>.netlify.app/api/mail`.

Then set `RELAY_URL` and `RELAY_KEY` on the Client Engine Worker.
