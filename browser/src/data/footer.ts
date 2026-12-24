import type { FooterConfig } from '@oimlsmart/site-shell/config'
import { SITE_URL } from './brand'
import { HOST_REGISTRY } from './host-registry'

export const FOOTER: FooterConfig = {
  origin: SITE_URL,
  description:
    'The resolutions and meetings of the OIML International Committee of Legal Metrology (CIML) and the OIML Conference, in the Edoxen format.',
  columns: [
    {
      heading: 'Programme',
      links: [
        { label: 'About OIML SMART', href: '/about/what-is-smart' },
        { label: 'Pilot programme', href: '/pilot' },
        { label: 'Contact', href: '/about/contact' },
        { label: 'Service status', href: 'https://status.oimlsmart.org', external: true },
        { label: 'GitHub', href: 'https://github.com/oimlsmart', external: true, icon: 'github' },
      ],
    },
  ],
  hosts: HOST_REGISTRY.map(h => ({ label: h.label, href: h.url })),
  attribution: [
    'A programme of the ',
    { label: 'International Organization of Legal Metrology', href: 'https://www.oiml.org', external: true },
    ', delivered by ',
    { label: 'Ribose', href: 'https://www.ribose.com', external: true },
  ],
  legal: [
    { label: 'Privacy', href: `${SITE_URL}/privacy` },
    { label: 'Terms', href: `${SITE_URL}/terms` },
  ],
  copyright: 'Content © OIML · Code © Ribose',
}
