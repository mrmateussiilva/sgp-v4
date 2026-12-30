import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Loader2, Eye, EyeOff, AlertCircle, CheckCircle2, Server } from 'lucide-react';
import { api, getApiUrl } from '../services/api';
import { useAuthStore } from '../store/authStore';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getErrorMessage } from '@/utils/errorHandler';
import { logger } from '@/utils/logger';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/ThemeToggle';
import { trackAction } from '@/services/telemetryService';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);

  const usernameRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const { toast } = useToast();

  useEffect(() => {
    if (usernameRef.current) {
      usernameRef.current.focus();
    }
  }, []);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (loading) return;

    setLoading(true);
    setErrorStatus(null);

    try {
      // Usar X-Silent-Request para evitar que o interceptor global onApiFailure
      // redirecione para a tela de ConfigApi durante o login.
      // Também definimos um timeout local mais curto para falhar rápido se offline.
      const loginRequest = { username: username.trim(), password };
      const response = await api.login(loginRequest);

      if (response.success && response.user_id && response.username && response.session_token) {
        const isAdmin = response.is_admin || false;
        const canUseActions = Boolean(isAdmin || response.can_use_actions);
        login({
          userId: response.user_id,
          username: response.username,
          sessionToken: response.session_token,
          isAdmin,
          canUseActions,
          setor: response.setor || 'geral',
        });
        trackAction('auth_login', 'session', { setor: response.setor || 'geral' }, true);
        toast({
          title: "Login realizado!",
          description: "Bem-vindo ao ecossistema SGP.",
        });
        navigate('/dashboard');
      } else {
        trackAction('auth_login', 'session', { reason: 'invalid_credentials' }, false);
        setErrorStatus(response.message || 'Usuário ou senha incorretos.');
      }
    } catch (err) {
      trackAction('auth_login', 'session', { reason: 'exception' }, false);
      const errorMessage = getErrorMessage(err);
      setErrorStatus(errorMessage);
      logger.error('Login error:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-white to-indigo-50/30 dark:from-neutral-950 dark:via-neutral-900 dark:to-neutral-950 p-4 relative">
      <div className="fixed top-4 right-4 z-50">
        <ThemeToggle variant="outline" />
      </div>
      <Card className="w-full max-w-[400px] shadow-2xl border-slate-200/50 dark:border-neutral-800 bg-white/90 dark:bg-card/95 backdrop-blur-md overflow-hidden animate-in fade-in zoom-in-95 duration-500">
        <CardHeader className="space-y-3 text-center pb-6 pt-8">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mb-1 transform transition-all hover:scale-110 hover:rotate-3 duration-300 shadow-inner">
            <Lock className="w-7 h-7 text-primary drop-shadow-sm" />
          </div>
          <div className="space-y-1.5">
            <CardTitle className="text-2xl font-black text-foreground tracking-tighter uppercase italic">
              SGP • FinderBit
            </CardTitle>
            <CardDescription className="text-muted-foreground font-bold text-sm">
              Entre com suas credenciais para acessar o sistema.
            </CardDescription>
          </div>

          {/* SaaS Benefits Section */}
          <div className="flex flex-col items-center gap-2 pt-2 pb-1">
            <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
              {[
                'Controle total da produção',
                'Gestão em tempo real',
                'Insights com SAFIRA'
              ].map((benefit, i) => (
                <div key={i} className="flex items-center gap-1.5 text-[10px] font-black text-slate-400 uppercase tracking-tight">
                  <CheckCircle2 className="h-3 w-3 text-green-500" />
                  {benefit}
                </div>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="px-8 pb-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="username" className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Usuário</Label>
              <Input
                id="username"
                ref={usernameRef}
                type="text"
                placeholder="Ex: mateus.silva"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setErrorStatus(null);
                }}
                required
                className={cn(
                  "h-12 bg-slate-50/50 dark:bg-neutral-900/60 transition-all duration-300 border-slate-200 dark:border-neutral-800 focus:bg-white dark:focus:bg-neutral-900 focus:ring-primary/10",
                  errorStatus && "border-red-400 focus:border-red-500 focus:ring-red-100"
                )}
                autoComplete="username"
                disabled={loading}
                noUppercase
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between ml-1">
                <Label htmlFor="password" className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Senha</Label>
              </div>
              <div className="relative group">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Sua senha secreta"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorStatus(null);
                  }}
                  required
                  className={cn(
                    "h-12 pr-12 bg-slate-50/50 dark:bg-neutral-900/60 transition-all duration-300 border-slate-200 dark:border-neutral-800 focus:bg-white dark:focus:bg-neutral-900 focus:ring-primary/10",
                    errorStatus && "border-red-400 focus:border-red-500 focus:ring-red-100"
                  )}
                  autoComplete="current-password"
                  disabled={loading}
                  noUppercase
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-300 hover:text-primary transition-colors duration-200"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {errorStatus && (
              <div className="flex items-center gap-3 p-4 bg-red-50 border border-red-100 rounded-xl text-red-600 text-[13px] font-bold animate-in fade-in slide-in-from-top-2 duration-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorStatus}</span>
              </div>
            )}

            <div className="space-y-4">
              <Button
                type="submit"
                className="w-full h-11 font-black text-[10px] uppercase tracking-[0.2em] shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all active:scale-[0.97]"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Entrando...
                  </>
                ) : 'Acessar Sistema'}
              </Button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => {
                    toast({
                      title: "Recuperação de Senha",
                      description: "Para redefinir sua senha de acesso, contate o administrador do sistema.",
                    });
                  }}
                  className="text-[10px] font-bold text-slate-400 hover:text-primary transition-colors uppercase tracking-widest"
                >
                  Esqueceu sua senha?
                </button>
              </div>
            </div>
          </form>

          <div className="mt-8 pt-6 border-t border-slate-100">
            <div className="flex flex-col items-center gap-4">
              <div className="flex items-center gap-3">
                <p className="text-[10px] font-black text-slate-300 uppercase tracking-tighter">
                  © FinderBit • SGP v{import.meta.env.VITE_APP_VERSION}
                </p>
                <div className="h-1 w-1 rounded-full bg-slate-200" />
                <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-green-50 border border-green-100">
                  <div className="h-1.5 w-1.5 rounded-full bg-green-500 animate-pulse" />
                  <span className="text-[9px] font-black text-green-600 uppercase tracking-tight">Sistema operacional</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('sgp:open-api-config'))}
                className="inline-flex items-center gap-1.5 text-[10px] font-bold text-slate-400 hover:text-primary transition-colors tracking-wide"
                title="Alterar endereço do servidor da API"
              >
                <Server className="h-3 w-3" />
                <span>Servidor: {getApiUrl() || 'não configurado'} (trocar)</span>
              </button>
              <a
                href="https://finderbit.com.br"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] font-bold text-slate-400 hover:text-primary transition-colors uppercase tracking-widest opacity-50 hover:opacity-100"
              >
                atendimento suporte
              </a>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
