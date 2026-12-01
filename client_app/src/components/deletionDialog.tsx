import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from "@mui/material"

interface Props  {
    onClose : () => void
    onDelete : () => void
    title : string
    content : string
    pending?: boolean
    error?: string
}

export default ({ onClose, onDelete, title, content, pending = false, error } : Props) => {


    return (
      <Dialog open onClose={pending ? undefined : onClose} aria-labelledby="deletion-dialog-title">
        <DialogTitle id="deletion-dialog-title">{ title }</DialogTitle>
        <DialogContent>
          <Typography>{ content }</Typography>
          {error && <Typography role="alert" color="error">{error}</Typography>}
        </DialogContent>
        <DialogActions>
          <Button onClick={onDelete} className="editor-delete-button" disabled={pending}>
            {pending ? 'Удаляем…' : 'Удалить'}
          </Button>
          <Button onClick={onClose} color="primary" disabled={pending} autoFocus>
            Отменить
          </Button>
        </DialogActions>
      </Dialog>
    )
}
