
import { useState } from 'react'
import { supabase } from '../lib/supabase'

function Auth() {
  const [isLogin, setIsLogin] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setLoading(true)
    setError('')
    setMessage('')

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        })

        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
        })

        if (error) throw error

        if (!data.session) {
          setMessage('Перевір пошту та підтвердь свою електронну адресу.')
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Сталася невідома помилка',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-card">
        <h1>WatchSync</h1>
        <p>Синхронізація перегляду між пристроями</p>

        <h2>{isLogin ? 'Вхід' : 'Створення акаунта'}</h2>

        <form onSubmit={handleSubmit}>
          <label htmlFor="email">Електронна пошта</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="example@email.com"
            required
          />

          <label htmlFor="password">Пароль</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Мінімум 6 символів"
            minLength={6}
            required
          />

          {error && <div className="auth-error">{error}</div>}
          {message && <div className="auth-message">{message}</div>}

          <button type="submit" disabled={loading}>
            {loading
              ? 'Зачекай...'
              : isLogin
                ? 'Увійти'
                : 'Зареєструватися'}
          </button>
        </form>

        <div className="auth-switch">
          {isLogin ? 'Ще немає акаунта?' : 'Вже маєш акаунт?'}
          <button
            type="button"
            onClick={() => {
              setIsLogin(!isLogin)
              setError('')
              setMessage('')
            }}
          >
            {isLogin ? 'Реєстрація' : 'Увійти'}
          </button>
        </div>
      </div>
    </main>
  )
}

export default Auth
