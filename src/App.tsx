import { Routes, Route, Navigate } from 'react-router-dom'
import { Layout } from './components/Layout'
import { ProjectPage } from './pages/ProjectPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { projects } from './data/projects'

// "/" 永远重定向到第一个章节（order 升序）
const firstProject = [...projects].sort((a, b) => a.order - b.order)[0]
const firstHref = firstProject ? `/project/${firstProject.slug}` : '/project/'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Navigate to={firstHref} replace />} />
        <Route path="project/:slug" element={<ProjectPage />} />
        <Route path="project/:slug/:chapterId" element={<ProjectPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
