import React from 'react'
import { EuiPanel } from '@elastic/eui'
import { css } from '@emotion/react'

const shellCss = (compact) => css`
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  height: ${compact ? 'auto' : 'calc(100vh - 220px)'};
  max-width: 100%;
`

const bodyCss = css`
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;

  table {
    width: 100%;
    border-collapse: collapse;
  }

  thead {
    position: sticky;
    top: 0;
    z-index: 2;
  }
`

export default function TableShell({ controls, children, compact = false }) {
  return (
    <EuiPanel paddingSize="s" hasBorder css={shellCss(compact)}>
      {controls ? <div css={css`flex: 0 0 auto; margin-bottom: 0.5rem;`}>{controls}</div> : null}
      <div css={bodyCss}>{children}</div>
    </EuiPanel>
  )
}
