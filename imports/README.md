# Local Emma imports

Put your Emma CSV at `imports/private/emma.csv`, then run:

```sh
npm run emma:import
```

This previews the file offline. To sign in with your usual email code and choose
where each exported account belongs, run:

```sh
npm run emma:import -- --setup
```

The account choices are saved locally. Choose **0** to skip an exported account;
create missing destination accounts in Finance before running setup again.

To save the reviewed transactions:

```sh
npm run emma:import -- --apply
```

If there are invalid records, the command stops before saving anything. Review
the record numbers in the preview, fix the CSV, or explicitly import valid rows
only with `--apply --skip-invalid`. Excluded records are skipped by default;
`--include-excluded` opts them in. Non-GBP amounts are never converted.

Use `--file "C:/path/export.csv"` for another CSV, or `--help` for all options.
The default target is https://finance.humza.website. For development, pass
`--origin http://localhost:8787`; mappings are bound to the signed-in person
and origin, so repeat setup when changing either.

`imports/private/` is excluded from Git and agent indexes. It holds the personal
CSV and `emma-mapping.json`; **never force-add these files**. Only this guide and
invented test fixtures belong in version control. Sign-in codes and cookies stay
in memory and are never saved. The command needs no database or deployment secrets.

Imports add Spending history only. They do not create bank accounts, card debt,
balance statements, savings movements or ISA contributions. Each request saves
up to 500 rows atomically. Completed requests remain saved if a later request
fails; rerunning skips existing Emma transaction IDs. Possible duplicates without
IDs are held back; review those in the site's importer if you need to force them.
