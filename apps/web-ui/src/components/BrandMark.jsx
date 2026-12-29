import { Group, Image, Text } from '@mantine/core'
import Leaf from '../ui/Leaf'

// The mill's logo when it has one, else the leaf in the theme's colours; with `label` beside it.
export default function BrandMark({ branding, label }) {
  return (
    <Group gap="xs" wrap="nowrap" miw={0} data-test-subj="shell-brand">
      {branding.mill_logo_url
        ? <Image src={branding.mill_logo_url} alt="" h={30} w="auto" fit="contain" />
        : <Leaf size={22} shade={6} />}
      {label && <Text fw={650} truncate>{label}</Text>}
    </Group>
  )
}
