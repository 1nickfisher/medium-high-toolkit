# Medium High Toolkit

Keep a cookbook you can open on your own computer. Read a recipe export, convert a Paprika collection, or build your own kitchen tools.

## Offline reader

1. [Download the toolkit ZIP](https://github.com/1nickfisher/medium-high-toolkit/archive/refs/heads/main.zip) and unzip it.
2. Open **reader/index.html** in a desktop browser. You can keep just that one HTML file.
3. Choose a JSON file from Medium High Settings, or try [examples/cookbook.json](examples/cookbook.json) from the ZIP.

Search by recipe, category or ingredient. Print a recipe or save individual photos from a v2 export. The reader runs entirely on your device, with no installation, account, analytics or network access. Older v1 files contain recipes only. Large photo libraries need enough memory to open the entire file.

## Bring your own recipes

With Node.js 22 or newer, run the following from the unzipped directory.

```sh
node lib/migrate.mjs my-recipes.paprikarecipes cookbook.json
```

Open the new file in the reader. The converter works locally with Paprika 3 archives and individual recipes. It includes supported embedded images and never fetches remote photos. Review any skipped entries before putting away your original backup.

## For developers

| Start here | What you can do |
| --- | --- |
| [Export format](docs/format.md) and [JSON Schema](schema/recipe-export.json) | Read or write a portable cookbook, including embedded photos |
| [Ingredient and migration utilities](docs/utilities.md) | Parse mixed fractions, convert compatible units and migrate a collection |
| [CLI](packages/cli/README.md) | Search recipes, manage a grocery list or upload photos |
| [JavaScript SDK and HTTP API](docs/api.md) | Integrate with your Medium High account from Node.js |
| [Agent skill](skills/recibee/SKILL.md) and [MCP setup](skills/recibee/references/mcp-configs.md) | Connect an assistant to the hosted service |

The CLI, hosted API and remote MCP require an account and appropriate permissions. The reader, export format and migration utilities work independently.

Run `npm test` from the repository root. Tests use synthetic data, with no credentials or dependency installation needed. Please leave your own exports, photos and tokens out of bug reports. For a security issue, contact support@mediumhigh.app privately.

## License

This toolkit is [MIT licensed](LICENSE). The [Medium High](https://mediumhigh.app) apps and hosted service are proprietary. No rights to the Medium High name, logo or other brand assets are granted. The license covers toolkit code and documentation. Your own cookbook stays yours.
