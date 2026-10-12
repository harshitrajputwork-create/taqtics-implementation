import type { ConfigOption } from './types'
import { PRODUCT_CATALOG } from './product-catalog'

// Keep ZIP team/geography defaults and the referenced Proposal product catalog.
// Used only by the sample preview; live pages load the team's saved options.
const PREVIEW_OPTION_LABELS = {
  sales_spoc: ['Pavan', 'Yudi', 'Ritik', 'Riti', 'Sharon', 'Shivangee'],
  country: [
    'India', 'UAE', 'US', 'UK', 'Africa', 'Philippines', 'Indonesia', 'Kuwait',
    'Egypt', 'Paris', 'Saudi', 'Middle East', 'Thailand', 'China', 'Australia',
    'Canada', 'Global', 'Malaysia',
  ],
  module: PRODUCT_CATALOG.map(product => product.name),
  kam: ['Siddharth', 'Nikhil', 'Akshatha', 'Ajesh', 'Ashish'],
} satisfies Record<ConfigOption['config_key'], string[]>

export const MOCK_CONFIG_OPTIONS: ConfigOption[] = Object.entries(PREVIEW_OPTION_LABELS).flatMap(
  ([configKey, labels]) => labels.map((label, index) => ({
    id: `preview-${configKey}-${index + 1}`,
    config_key: configKey as ConfigOption['config_key'],
    label,
    sort_order: index + 1,
    created_at: '2026-10-05T09:00:00Z',
  })),
)
