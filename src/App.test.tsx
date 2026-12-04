import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('앱 제목을 렌더링한다', () => {
    render(<App />)
    expect(screen.getByText('파트 일정·리소스 관리')).toBeInTheDocument()
  })
})
