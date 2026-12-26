import { Navigate, Route, Routes } from 'react-router-dom'
import { OrderPage } from './pages/OrderPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/orders/853933" replace />} />
      <Route path="/orders/:number" element={<OrderPage />} />
      <Route path="*" element={<Navigate to="/orders/853933" replace />} />
    </Routes>
  )
}
