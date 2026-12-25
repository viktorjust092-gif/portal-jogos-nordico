const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

const tentativas = new Map();

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Método não permitido' };
  }

  const ip = event.headers['client-ip'] || 'desconhecido';
  const agora = Date.now();
  const registro = tentativas.get(ip) || { count: 0, bloqueadoAte: 0 };

  if (agora < registro.bloqueadoAte) {
    return {
      statusCode: 429,
      body: JSON.stringify({ error: 'Muitas tentativas. Aguarde 15 minutos.' })
    };
  }

  try {
    const body = JSON.parse(event.body);
    const { action, password, gameId } = body;

    if (!password || password !== ADMIN_PASSWORD) {
      registro.count += 1;
      if (registro.count >= 5) {
        registro.bloqueadoAte = agora + 15 * 60 * 1000;
      }
      tentativas.set(ip, registro);
      return { statusCode: 401, body: JSON.stringify({ error: 'Senha incorreta.' }) };
    }

    tentativas.delete(ip);
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    if (action === 'list_pending') {
      const { data, error } = await supabase
        .from('jogos')
        .select('*')
        .eq('status', 'pendente')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return { statusCode: 200, body: JSON.stringify({ jogos: data }) };
    }

    if (action === 'approve' && gameId) {
      const { error } = await supabase
        .from('jogos')
        .update({ status: 'aprovado' })
        .eq('id', gameId);

      if (error) throw error;
      return { statusCode: 200, body: JSON.stringify({ message: 'Jogo aprovado e publicado!' }) };
    }

    if (action === 'reject' && gameId) {
      const { data: jogo } = await supabase.from('jogos').select('*').eq('id', gameId).single();
      
      if (jogo) {
        const arquivosParaRemover = [];
        if (jogo.apk_path) arquivosParaRemover.push(jogo.apk_path);
        if (jogo.media_path) arquivosParaRemover.push(jogo.media_path);
        if (arquivosParaRemover.length > 0) {
          await supabase.storage.from('arquivos-jogos').remove(arquivosParaRemover);
        }
        await supabase.from('jogos').delete().eq('id', gameId);
      }

      return { statusCode: 200, body: JSON.stringify({ message: 'Jogo descartado e removido.' }) };
    }

    return { statusCode: 400, body: JSON.stringify({ error: 'Ação inválida' }) };
  } catch (err) {
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
