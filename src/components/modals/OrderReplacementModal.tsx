import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useModalStore } from '@/store/useModalStore';
import { useToast } from '@/hooks/use-toast';
import { api } from '@/services/api';
import { logger } from '@/utils/logger';
import { RefreshCw, History, ChevronRight, Zap, AlertCircle } from 'lucide-react';

const MOTIVO_PRESETS = [
    'Erro de impressão',
    'Erro de costura',
    'Defeito no material',
    'Solicitação do cliente',
];

export function OrderReplacementModal() {
    const { replacementDialogOpen, orderToReplace, closeReplacementModal } = useModalStore();
    const { toast } = useToast();
    const [motivo, setMotivo] = useState('');
    const [dataEntregaPrevista, setDataEntregaPrevista] = useState('');
    const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const orderItems = orderToReplace?.items ?? [];

    useEffect(() => {
        if (replacementDialogOpen) {
            setMotivo('');
            setDataEntregaPrevista('');
            setSelectedIndices((orderToReplace?.items ?? []).map((_, idx) => idx));
            setIsSubmitting(false);
        }
    }, [replacementDialogOpen, orderToReplace?.id]);

    const toggleItemIndex = (idx: number) => {
        setSelectedIndices((prev) =>
            prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
        );
    };

    const toggleSelectAllItems = () => {
        if (selectedIndices.length === orderItems.length) {
            setSelectedIndices([]);
        } else {
            setSelectedIndices(orderItems.map((_, idx) => idx));
        }
    };

    const handleReplacementConfirm = async (zeroValues: boolean) => {
        if (!orderToReplace || isSubmitting) return;

        const trimmedMotivo = motivo.trim();
        if (!trimmedMotivo) {
            toast({
                title: 'Informe o motivo',
                description: 'Preencha ou selecione o motivo da reposição para manter o histórico rastreável.',
                variant: 'destructive',
            });
            return;
        }

        if (orderItems.length > 0 && selectedIndices.length === 0) {
            toast({
                title: 'Selecione os itens',
                description: 'Marque ao menos um item do pedido para gerar a ficha de reposição.',
                variant: 'destructive',
            });
            return;
        }

        try {
            setIsSubmitting(true);
            closeReplacementModal();
            toast({
                title: 'Criando ficha de reposição...',
                description: 'Gerando nova via de produção e registrando vínculo.',
            });

            const replacementOptions: {
                zeroValues: boolean;
                motivo: string;
                data_entrega?: string;
                selectedItemIndices?: number[];
            } = {
                zeroValues,
                motivo: trimmedMotivo,
            };

            if (dataEntregaPrevista.trim()) {
                replacementOptions.data_entrega = dataEntregaPrevista.trim();
            }
            if (orderItems.length > 0 && selectedIndices.length < orderItems.length) {
                replacementOptions.selectedItemIndices = selectedIndices;
            }

            const newOrder = await api.createReplacementOrder(orderToReplace.id, replacementOptions);

            toast({
                title: 'Reposição Gerada',
                description: `Nova ficha #${newOrder.numero || newOrder.id} criada e vinculada com sucesso!`,
            });

        } catch (error) {
            logger.error('Erro ao criar reposição:', error);
            toast({
                title: 'Erro',
                description: error instanceof Error ? error.message : 'Erro ao criar ficha de reposição',
                variant: 'destructive',
            });
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <Dialog open={replacementDialogOpen} onOpenChange={closeReplacementModal}>
            <DialogContent className="sm:max-w-md border-none shadow-2xl p-0 overflow-hidden">
                <div className="bg-gradient-to-br from-primary/10 via-background to-background p-6">
                    <DialogHeader className="mb-4">
                        <div className="flex items-center gap-3">
                            <div className="bg-primary/10 p-2.5 rounded-xl">
                                <RefreshCw className="h-6 w-6 text-primary animate-spin-slow" />
                            </div>
                            <div>
                                <DialogTitle className="text-xl font-bold">Gerar Reposição</DialogTitle>
                                <DialogDescription className="text-sm font-medium mt-1 break-words">
                                    Pedido #{orderToReplace?.numero || orderToReplace?.id} •{' '}
                                    {orderToReplace?.cliente || orderToReplace?.customer_name}
                                </DialogDescription>
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="space-y-2 mb-4">
                        <Label htmlFor="replacement-motivo" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Motivo da reposição *
                        </Label>
                        <Input
                            id="replacement-motivo"
                            noUppercase
                            value={motivo}
                            onChange={(e) => setMotivo(e.target.value)}
                            placeholder="Ex.: Erro de impressão na borda direita"
                            maxLength={200}
                        />
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {MOTIVO_PRESETS.map((preset) => (
                                <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setMotivo(preset)}
                                    className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                                        motivo === preset
                                            ? 'bg-primary text-primary-foreground border-primary'
                                            : 'bg-background text-muted-foreground border-border hover:border-primary/50 hover:text-foreground'
                                    }`}
                                >
                                    {preset}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-1.5 mb-4">
                        <Label
                            htmlFor="replacement-data-entrega"
                            className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                        >
                            Nova previsão de entrega (opcional)
                        </Label>
                        <Input
                            id="replacement-data-entrega"
                            type="date"
                            value={dataEntregaPrevista}
                            onChange={(e) => setDataEntregaPrevista(e.target.value)}
                            className="h-9 text-xs"
                        />
                    </div>

                    {orderItems.length > 0 && (
                        <div className="space-y-2 mb-4">
                            <div className="flex items-center justify-between">
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                    Itens na reposição ({selectedIndices.length}/{orderItems.length})
                                </Label>
                                {orderItems.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={toggleSelectAllItems}
                                        className="text-[11px] font-semibold text-primary hover:underline"
                                    >
                                        {selectedIndices.length === orderItems.length ? 'Desmarcar todos' : 'Marcar todos'}
                                    </button>
                                )}
                            </div>
                            <div className="max-h-36 overflow-y-auto rounded-xl border border-border/70 bg-background/80 divide-y divide-border/50">
                                {orderItems.map((item, idx) => {
                                    const checked = selectedIndices.includes(idx);
                                    const dims =
                                        item.largura && item.altura ? ` (${item.largura}x${item.altura}m)` : '';
                                    const title =
                                        item.descricao || item.item_name || item.tipo_producao || `Item ${idx + 1}`;
                                    return (
                                        <label
                                            key={`${item.id ?? 'it'}-${idx}`}
                                            htmlFor={`rep-item-${idx}`}
                                            className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-muted/40 select-none"
                                        >
                                            <Checkbox
                                                id={`rep-item-${idx}`}
                                                checked={checked}
                                                onCheckedChange={() => toggleItemIndex(idx)}
                                            />
                                            <span className="flex-1 truncate font-medium">
                                                {item.quantity ? `${item.quantity}x ` : ''}
                                                {title}
                                                {dims}
                                            </span>
                                            {item.tecido && (
                                                <span className="text-[10px] text-muted-foreground shrink-0">
                                                    {item.tecido}
                                                </span>
                                            )}
                                        </label>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 py-1">
                        <Button
                            variant="outline"
                            disabled={isSubmitting}
                            className="group relative flex items-center justify-start h-auto p-4 gap-4 text-left hover:border-primary/50 hover:bg-primary/5 transition-all duration-300 rounded-2xl border-2 border-muted overflow-hidden whitespace-normal"
                            onClick={() => handleReplacementConfirm(false)}
                        >
                            <div className="bg-muted group-hover:bg-primary/10 p-3 rounded-2xl transition-colors duration-300 flex-shrink-0">
                                <History className="h-6 w-6 text-muted-foreground group-hover:text-primary transition-colors duration-300" />
                            </div>
                            <div className="flex-1 flex flex-col gap-1 pr-2">
                                <span className="font-bold text-base leading-tight">Valores Originais</span>
                                <span className="text-xs text-muted-foreground font-normal leading-relaxed whitespace-normal">
                                    Copia integralmente os preços e frete do pedido original. Usar quando o
                                    cliente pagará pela nova peça.
                                </span>
                            </div>
                            <ChevronRight className="h-5 w-5 text-muted-foreground/30 group-hover:text-primary/50 group-hover:translate-x-1 transition-all duration-300 flex-shrink-0" />
                        </Button>

                        <Button
                            variant="outline"
                            disabled={isSubmitting}
                            className="group relative flex items-center justify-start h-auto p-4 gap-4 text-left border-2 border-orange-100 hover:border-orange-400 hover:bg-orange-50/50 dark:border-orange-900/20 dark:hover:bg-orange-950/20 transition-all duration-300 rounded-2xl overflow-hidden whitespace-normal"
                            onClick={() => handleReplacementConfirm(true)}
                        >
                            <div className="absolute top-0 right-0">
                                <div className="bg-orange-500 text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl flex items-center gap-1 shadow-sm">
                                    <Zap className="h-3 w-3 fill-current" />
                                    RECOMENDADO
                                </div>
                            </div>
                            <div className="bg-orange-100 dark:bg-orange-900/30 group-hover:bg-orange-200 dark:group-hover:bg-orange-900/50 p-3 rounded-2xl transition-colors duration-300 flex-shrink-0">
                                <Zap className="h-6 w-6 text-orange-600 dark:text-orange-400 transition-colors duration-300 fill-current" />
                            </div>
                            <div className="flex-1 flex flex-col gap-1 mt-1 pr-2">
                                <span className="font-bold text-base text-orange-700 dark:text-orange-400 leading-tight">
                                    Cortesia (Valores Zerados)
                                </span>
                                <span className="text-xs text-muted-foreground font-normal leading-relaxed whitespace-normal">
                                    Zera todos os preços unitários e o frete. Ideal para casos de erro interno,
                                    garantia ou cortesia.
                                </span>
                            </div>
                            <ChevronRight className="h-5 w-5 text-orange-300 group-hover:text-orange-500 group-hover:translate-x-1 transition-all duration-300 flex-shrink-0" />
                        </Button>
                    </div>

                    <div className="mt-4 flex items-start gap-2.5 p-3 bg-blue-50/50 dark:bg-blue-900/10 border border-blue-100/50 dark:border-blue-900/20 rounded-xl">
                        <AlertCircle className="h-4 w-4 text-blue-500 mt-0.5 flex-shrink-0" />
                        <p className="text-[11px] text-blue-700/80 dark:text-blue-400/80 leading-normal italic">
                            O status será resetado para <strong>Pendente</strong>, uma nova ficha numerada será
                            gerada e o vínculo oficial ficará registrado em Reposições.
                        </p>
                    </div>
                </div>

                <DialogFooter className="bg-muted/30 p-4 border-t border-muted">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={closeReplacementModal}
                        className="hover:bg-background/80"
                    >
                        Cancelar Operação
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
